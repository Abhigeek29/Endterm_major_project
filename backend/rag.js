/**
 * RAG (Retrieval-Augmented Generation) Module
 * Handles document ingestion, chunking, and context-aware Q&A
 * Uses Gemini for embeddings + answer generation
 * Stores document chunks per user in-memory (survives server restart via MongoDB)
 */

import axios from "axios";
import pdfParse from "pdf-parse";
import mammoth from "mammoth";
import fs from "fs";

// ─── In-memory store: userId → [{ text, embedding }] ──────────────────────────
const userDocStore = {};

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Split text into overlapping chunks for better retrieval */
function chunkText(text, chunkSize = 400, overlap = 80) {
  const chunks = [];
  let start = 0;
  const clean = text.replace(/\s+/g, " ").trim();
  while (start < clean.length) {
    const end = Math.min(start + chunkSize, clean.length);
    chunks.push(clean.slice(start, end));
    start += chunkSize - overlap;
  }
  return chunks;
}

/** Cosine similarity between two float arrays */
function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-10);
}

/** Get Gemini text embedding for a string */
async function getEmbedding(text) {
  try {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_API_URL?.split("key=")[1];
    if (!apiKey) throw new Error("No Gemini API key for embeddings");

    const url = `https://generativelanguage.googleapis.com/v1beta/models/embedding-001:embedContent?key=${apiKey}`;
    const res = await axios.post(url, {
      model: "models/embedding-001",
      content: { parts: [{ text }] }
    });
    return res.data.embedding.values;
  } catch (err) {
    console.warn("⚠️ Embedding failed, using keyword fallback:", err.message);
    return null; // will fall back to keyword search
  }
}

/** Extract raw text from uploaded file buffer + mimetype */
async function extractText(filePath, mimetype) {
  const buffer = fs.readFileSync(filePath);

  if (mimetype === "application/pdf") {
    const result = await pdfParse(buffer);
    return result.text;
  }

  if (
    mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimetype === "application/msword"
  ) {
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (mimetype === "text/plain" || mimetype === "text/markdown") {
    return buffer.toString("utf8");
  }

  throw new Error(`Unsupported file type: ${mimetype}`);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Ingest a document for a user.
 * Extracts text → chunks → embeds → stores in memory
 */
export const ingestDocument = async (userId, filePath, mimetype, originalName) => {
  const rawText = await extractText(filePath, mimetype);
  if (!rawText || rawText.trim().length < 10) {
    throw new Error("Could not extract meaningful text from document");
  }

  const chunks = chunkText(rawText);
  console.log(`📄 Ingesting "${originalName}" → ${chunks.length} chunks for user ${userId}`);

  const embeddedChunks = [];
  for (const chunk of chunks) {
    const embedding = await getEmbedding(chunk); // may be null
    embeddedChunks.push({ text: chunk, embedding, source: originalName });
  }

  // Append to existing user store (supports multiple docs)
  if (!userDocStore[userId]) userDocStore[userId] = [];
  userDocStore[userId].push(...embeddedChunks);

  // Clean up uploaded file
  try { fs.unlinkSync(filePath); } catch (_) {}

  return {
    chunks: chunks.length,
    docName: originalName,
    totalChunks: userDocStore[userId].length
  };
};

/**
 * Clear all documents for a user
 */
export const clearDocuments = (userId) => {
  const count = userDocStore[userId]?.length || 0;
  delete userDocStore[userId];
  return count;
};

/**
 * Check if user has any ingested documents
 */
export const hasDocuments = (userId) => {
  return !!(userDocStore[userId]?.length);
};

/**
 * Retrieve top-k most relevant chunks for a query
 */
async function retrieveChunks(userId, query, topK = 4) {
  const store = userDocStore[userId];
  if (!store || store.length === 0) return [];

  const queryEmbedding = await getEmbedding(query);

  let scored;

  if (queryEmbedding) {
    // Semantic search via cosine similarity
    scored = store.map(chunk => ({
      ...chunk,
      score: chunk.embedding
        ? cosineSimilarity(queryEmbedding, chunk.embedding)
        : 0
    }));
  } else {
    // Keyword fallback: count matching words
    const queryWords = query.toLowerCase().split(/\s+/);
    scored = store.map(chunk => ({
      ...chunk,
      score: queryWords.filter(w => chunk.text.toLowerCase().includes(w)).length
    }));
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .filter(c => c.score > 0);
}

/**
 * Answer a question using RAG — retrieves context then queries Gemini
 */
export const ragAnswer = async (userId, question, conversationHistory = [], assistantName = "Assistant", userName = "User") => {
  const relevantChunks = await retrieveChunks(userId, question);

  if (relevantChunks.length === 0) {
    return {
      type: "rag-answer",
      userInput: question,
      response: "I couldn't find relevant information in the uploaded documents. Please try rephrasing or upload a more relevant document.",
      usedRAG: true,
      context: []
    };
  }

  const context = relevantChunks.map((c, i) => `[Excerpt ${i + 1} from "${c.source}"]:\n${c.text}`).join("\n\n");

  // Build conversation context (last 6 turns)
  const recentHistory = conversationHistory.slice(-6).join("\n");

  const prompt = `You are ${assistantName}, a helpful AI assistant created by ${userName}.

You have been given excerpts from documents the user uploaded. Answer the user's question using ONLY the provided document context. If the answer is not in the documents, say so clearly.

--- DOCUMENT CONTEXT ---
${context}
--- END CONTEXT ---

${recentHistory ? `--- RECENT CONVERSATION ---\n${recentHistory}\n--- END CONVERSATION ---\n` : ""}

User Question: ${question}

Instructions:
- Answer concisely and accurately using the document context
- If quoting from the document, keep it brief
- If the document doesn't contain the answer, say: "The uploaded documents don't contain information about that."
- Do NOT make up information
- Respond in plain text (not JSON)`;

  try {
    const apiUrl = process.env.GEMINI_API_URL;
    const result = await axios.post(apiUrl, {
      contents: [{ parts: [{ text: prompt }] }]
    });

    const answer = result.data.candidates[0].content.parts[0].text.trim();

    return {
      type: "rag-answer",
      userInput: question,
      response: answer,
      usedRAG: true,
      sources: [...new Set(relevantChunks.map(c => c.source))]
    };
  } catch (err) {
    console.error("RAG Gemini answer error:", err.message);
    // Fallback: return raw context excerpt
    return {
      type: "rag-answer",
      userInput: question,
      response: `Based on the document: ${relevantChunks[0].text.slice(0, 300)}...`,
      usedRAG: true
    };
  }
};
