import fs from "fs";
import uploadOnCloudinary from "../config/cloudinary.js";
import geminiResponse from "../gemini.js";
import ollamaResponse from "../ollama.js";
import User from "../models/user.model.js";
import moment from "moment";
import {
  ingestDocument,
  getRAGContext,
  hasDocument as ragHasDocument,
  getDocumentName,
  clearDocuments as ragClearDocuments,
} from "../rag/ragEngine.js";

// ─── GET CURRENT USER ─────────────────────────────────────────────────────────
export const getCurrentUser = async (req, res) => {
  try {
    const userId = req.userId;
    const user = await User.findById(userId).select("-password");
    if (!user) return res.status(400).json({ message: "user not found" });
    const userObj = user.toObject();
    userObj.hasDocument = ragHasDocument(userId);
    userObj.documentName = getDocumentName(userId);
    return res.status(200).json(userObj);
  } catch (error) {
    return res.status(400).json({ message: "get current user error" });
  }
};

// ─── UPDATE ASSISTANT ─────────────────────────────────────────────────────────
export const updateAssistant = async (req, res) => {
  try {
    const { assistantName, imageUrl } = req.body;
    let assistantImage;
    if (req.file) {
      assistantImage = await uploadOnCloudinary(req.file.path);
    } else {
      assistantImage = imageUrl;
    }
    const user = await User.findByIdAndUpdate(
      req.userId,
      { assistantName, assistantImage },
      { new: true }
    ).select("-password");
    return res.status(200).json(user);
  } catch (error) {
    return res.status(400).json({ message: "updateAssistantError user error" });
  }
};

// ─── UPLOAD DOCUMENT (RAG) ────────────────────────────────────────────────────
export const uploadDocument = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No document uploaded" });
    }
    const chunkCount = await ingestDocument(
      req.userId,
      req.file.path,
      req.file.mimetype,
      req.file.originalname
    );
    try { fs.unlinkSync(req.file.path); } catch (_) {}
    return res.status(200).json({
      message: "Document uploaded and indexed",
      filename: req.file.originalname,
      chunks: chunkCount,
    });
  } catch (error) {
    console.error("uploadDocument error:", error);
    return res.status(500).json({ message: "Failed to process document" });
  }
};

// ─── CLEAR DOCUMENTS (RAG) ────────────────────────────────────────────────────
export const clearUserDocuments = async (req, res) => {
  try {
    ragClearDocuments(req.userId);
    return res.status(200).json({ message: "Documents cleared" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to clear documents" });
  }
};

// ─── BASIC FALLBACK ───────────────────────────────────────────────────────────
function basicFallback(command) {
  const lower = command.toLowerCase();
  if (lower.includes("youtube")) {
    const q = command.replace(/youtube|search|on|for/gi, "").trim();
    return { type: "youtube-search", userInput: q || command, response: `Searching YouTube for "${q || command}"` };
  }
  if (lower.includes("google") || lower.includes("search")) {
    const q = command.replace(/google|search/gi, "").trim();
    return { type: "google-search", userInput: q || command, response: `Searching Google for "${q || command}"` };
  }
  if (lower.includes("linkedin")) return { type: "linkedin-open", userInput: command, response: "Opening LinkedIn" };
  if (lower.includes("weather")) return { type: "weather-show", userInput: command, response: "Showing weather" };
  if (lower.includes("calculator") || lower.includes("calculate") || lower.includes("math"))
    return { type: "calculator-open", userInput: command, response: "Opening calculator" };
  if (lower.includes("facebook")) return { type: "facebook-open", userInput: command, response: "Opening Facebook" };
  if (lower.includes("instagram")) return { type: "instagram-open", userInput: command, response: "Opening Instagram" };
  if (lower.includes("time")) return { type: "get-time", userInput: command, response: `Current time is ${moment().format("hh:mm A")}` };
  if (lower.includes("date")) return { type: "get-date", userInput: command, response: `Current date is ${moment().format("YYYY-MM-DD")}` };
  if (lower.includes("day")) return { type: "get-day", userInput: command, response: `Today is ${moment().format("dddd")}` };
  return {
    type: "general",
    userInput: command,
    response: "I'm currently offline. I can still search YouTube, Google, open LinkedIn, show weather, or open the calculator — just say what you need.",
  };
}

// ─── ASK TO ASSISTANT ─────────────────────────────────────────────────────────
export const askToAssistant = async (req, res) => {
  try {
    const { command, ragMode } = req.body;
    const user = await User.findById(req.userId);

    user.history = user.history.map((item) =>
      item.startsWith("User:") || item.startsWith("Assistant:") ? item : `User: ${item}`
    );
    user.history.push(`User: ${command}`);
    await user.save();

    const userName = user.name;
    const assistantName = user.assistantName;

    const badPatterns = [
      "Hi! I'd love to help", "chatbot user", "transitivity",
      "logic game", "JSON format", "Here's a breakdown", "curious user",
    ];

    const cleanHistory = user.history
      .filter((item) => !badPatterns.some((p) => item.includes(p)))
      .slice(-10);
    const context = cleanHistory.join("\n");

    // RAG path — dedicated Ollama call with document context
    if (ragMode && ragHasDocument(req.userId)) {
      const ragContext = getRAGContext(req.userId, command);
      const ragPrompt = `You are ${assistantName}. Answer ONLY from the document below. Do NOT mention Elon Musk, Twitter, or anything not in the document. Do NOT make up information. Be specific and factual. Respond in plain text.

DOCUMENT CONTENT:
"""
${ragContext}
"""
Previous conversation:
${user.history.slice(-6).join("\n")}

Question: ${command}
Answer:`;

      try {
        const axios = (await import("axios")).default;
        const ollamaRaw = await axios.post("http://localhost:11434/api/generate", {
          model: "qwen2.5:1.5b",
          stream: false,
          prompt: ragPrompt,
        });
        const answer = ollamaRaw.data.response?.trim() || "Could not extract answer from document.";
        user.history.push(`Assistant: ${answer}`);
        await user.save();
        return res.json({ type: "rag-answer", userInput: command, response: answer });
      } catch (err) {
        console.log("RAG Ollama error:", err.message);
        return res.json({ type: "rag-answer", userInput: command, response: "Could not answer from document. Try again." });
      }
    }

    // const enhancedCommand = `Previous conversation:\n${context}\n\nCurrent question:\n${command}`;

    const enhancedCommand = `Previous conversation:\n${context}\n\nCurrent question:\n${command}`;

    // Ollama → Gemini → basic fallback
    let gemResult;
    try {
      gemResult = await ollamaResponse(enhancedCommand, assistantName, userName);
    } catch (err1) {
      console.log("⚠️ Ollama failed, switching to Gemini");
      try {
        gemResult = await geminiResponse(enhancedCommand, assistantName, userName);
      } catch (err2) {
        console.log("⚠️ Gemini failed, using basic fallback");
        gemResult = basicFallback(command);
      }
    }

    // Safety normalisations
    if (!gemResult.response || typeof gemResult.response !== "string") gemResult.response = "Alright, working on it.";
    if (!gemResult.userInput || typeof gemResult.userInput !== "string") gemResult.userInput = command;
    if (gemResult.userInput.includes("Current question:")) {
      gemResult.userInput = gemResult.userInput.split("Current question:").pop().trim();
    }
    if (!gemResult.type || typeof gemResult.type !== "string") gemResult.type = "general";

    // Type resolution
    let type = gemResult.type;
    if (type.includes("|")) {
      const parts = type.split("|").map((t) => t.trim());
      if (parts.includes("youtube-play")) type = "youtube-play";
      else if (parts.includes("youtube-search")) type = "youtube-search";
      else if (parts.includes("google-search")) type = "google-search";
      else if (parts.includes("facebook-open")) type = "facebook-open";
      else if (parts.includes("instagram-open")) type = "instagram-open";
      else type = parts[0];
    }
    if (!type || typeof type !== "string") type = "general";

    // ─── SMART PATTERN OVERRIDE ─────────────────────────────────────────────────
    const lowerCommand = command.toLowerCase();

    // Time/Date queries - highest priority
    if (lowerCommand.match(/\b(what time|current time|time is|tell.*time)\b/)) {
      type = "get-time";
    } else if (lowerCommand.match(/\b(what.*date|current date|today.*date|date is)\b/)) {
      type = "get-date";
    } else if (lowerCommand.match(/\b(what day|which day|today|day is)\b/) && !lowerCommand.includes("birthday")) {
      type = "get-day";
    }
    // Math calculations
    else if (lowerCommand.match(/\b(\d+\s*[\+\-\*x×÷\/]\s*\d+|calculate|multiply|divide|times|plus|minus)\b/)) {
      type = "calculator-open";
    }
    // Weather queries
    else if (lowerCommand.match(/\b(weather|temperature|forecast|climate)\b/)) {
      type = "weather-show";
    }
    // Navigation - only if explicitly mentioned
    else if (lowerCommand.includes("youtube") && lowerCommand.match(/\b(search|find|look for)\b/)) {
      type = "youtube-search";
    } else if (lowerCommand.includes("youtube") && lowerCommand.match(/\b(open)\b/)) {
      type = "youtube-play";
    } else if (lowerCommand.includes("google") && lowerCommand.match(/\b(search)\b/)) {
      type = "google-search";
    } else if (lowerCommand.includes("facebook")) {
      type = "facebook-open";
    } else if (lowerCommand.includes("instagram")) {
      type = "instagram-open";
    } else if (lowerCommand.includes("linkedin")) {
      type = "linkedin-open";
    }

    // Store reply
    const safeResponse = gemResult.response || "";
    const isBadResponse = badPatterns.some((p) => safeResponse.includes(p)) || safeResponse.length > 300;
    if (!isBadResponse) {
      user.history.push(`Assistant: ${safeResponse}`);
      await user.save();
    }

    // ─── DIRECT HANDLERS FOR COMMON QUERIES ──────────────────────────────────────

    // Time/date/day/month - provide actual values
    if (type === "get-time") {
      return res.json({ type, userInput: command, response: `The current time is ${moment().format("h:mm A")}` });
    }
    if (type === "get-date") {
      return res.json({ type, userInput: command, response: `Today's date is ${moment().format("MMMM Do, YYYY")}` });
    }
    if (type === "get-day") {
      return res.json({ type, userInput: command, response: `Today is ${moment().format("dddd")}` });
    }
    if (type === "get-month") {
      return res.json({ type, userInput: command, response: `This month is ${moment().format("MMMM")}` });
    }

    // Calculator - try to evaluate simple math
    if (type === "calculator-open") {
      const mathMatch = command.match(/(\d+)\s*(times|x|×|\*|multiplied by)\s*(\d+)/i);
      if (mathMatch) {
        const result = parseInt(mathMatch[1]) * parseInt(mathMatch[3]);
        return res.json({ type, userInput: command, response: `The result is ${result}` });
      }
      const addMatch = command.match(/(\d+)\s*(plus|\+|add)\s*(\d+)/i);
      if (addMatch) {
        const result = parseInt(addMatch[1]) + parseInt(addMatch[3]);
        return res.json({ type, userInput: command, response: `The result is ${result}` });
      }
      const subMatch = command.match(/(\d+)\s*(minus|\-|subtract)\s*(\d+)/i);
      if (subMatch) {
        const result = parseInt(subMatch[1]) - parseInt(subMatch[3]);
        return res.json({ type, userInput: command, response: `The result is ${result}` });
      }
      const divMatch = command.match(/(\d+)\s*(divided by|÷|\/)\s*(\d+)/i);
      if (divMatch) {
        const result = parseInt(divMatch[1]) / parseInt(divMatch[3]);
        return res.json({ type, userInput: command, response: `The result is ${result}` });
      }
      // Fallback to AI if pattern doesn't match
      return res.json({ type, userInput: command, response: gemResult.response || "I can help with calculations. Please specify the numbers clearly." });
    }

    return res.json({ type, userInput: gemResult.userInput, response: gemResult.response });
  } catch (error) {
    console.log(error);
    return res.status(500).json({ response: "ask assistant error" });
  }
};
