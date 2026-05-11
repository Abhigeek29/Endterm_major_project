import { createRequire } from "module";
const require = createRequire(import.meta.url);
import fs from "fs";
import path from "path";

const documentStore = new Map();

async function extractText(filePath, mimetype) {
  const ext = path.extname(filePath).toLowerCase();

  if (mimetype === "text/plain" || mimetype === "text/markdown" || ext === ".txt" || ext === ".md") {
    return fs.readFileSync(filePath, "utf-8");
  }

  if (mimetype === "application/pdf" || ext === ".pdf") {
    try {
      const { PDFParse } = require("pdf-parse");
      const buffer = fs.readFileSync(filePath);
      const parser = new PDFParse({ data: buffer });
      const result = await parser.getText();
      return result.text;
    } catch (err) {
      console.error("PDF parse error:", err.message);
      return "";
    }
  }

  if (
    mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimetype === "application/msword" ||
    ext === ".docx" || ext === ".doc"
  ) {
    const mammoth = require("mammoth");
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }

  return fs.readFileSync(filePath, "utf-8");
}

function chunkText(text, chunkSize = 500, overlap = 80) {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  let i = 0;
  while (i < words.length) {
    const chunk = words.slice(i, i + chunkSize).join(" ");
    chunks.push(chunk);
    i += chunkSize - overlap;
  }
  return chunks;
}

function scoredRelevance(query, chunk) {
  const qWords = new Set(query.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/));
  const cWords = chunk.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/);
  let hits = 0;
  for (const w of cWords) { if (qWords.has(w)) hits++; }
  return hits;
}

function retrieveTopChunks(query, chunks, topK = 4) {
  const scored = chunks.map((chunk, i) => ({ chunk, score: scoredRelevance(query, chunk), i }));
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.slice(0, topK).map((s) => s.chunk);
}

export async function ingestDocument(userId, filePath, mimetype, filename) {
  const text = await extractText(filePath, mimetype);
  const chunks = chunkText(text);
  documentStore.set(String(userId), { chunks, filename });
  console.log(`[RAG] Ingested ${chunks.length} chunks for user ${userId} (${filename})`);
  return chunks.length;
}

export function hasDocument(userId) {
  return documentStore.has(String(userId));
}

export function getDocumentName(userId) {
  return documentStore.get(String(userId))?.filename || null;
}

export function getRAGContext(userId, query) {
  const store = documentStore.get(String(userId));
  if (!store) return null;

  if (store.chunks.length <= 20) {
    return store.chunks.join("\n\n---\n\n");
  }

  const summaryKeywords = ["summarize", "summary", "overview", "brief", "describe", "what is", "what does", "tell me about", "explain"];
  const isSummary = summaryKeywords.some(k => query.toLowerCase().includes(k));
  if (isSummary) {
    return store.chunks.join("\n\n---\n\n");
  }

  const topChunks = retrieveTopChunks(query, store.chunks, 8);
  return topChunks.join("\n\n---\n\n");
}

export function clearDocuments(userId) {
  documentStore.delete(String(userId));
  console.log(`[RAG] Cleared documents for user ${userId}`);
}