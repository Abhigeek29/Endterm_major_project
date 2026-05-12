import axios from "axios";

const ollamaResponse = async (command, assistantName, userName) => {
  try {
    const prompt = `
You are ${assistantName}, a virtual assistant created by ${userName}.

STRICT RULES:
- Respond ONLY in valid JSON
- NO explanations, NO extra text
- ONLY ONE JSON object

FORMAT:
{
  "type": "type-here",
  "userInput": "clean input",
  "response": "helpful answer"
}

INTENT TYPES:
- "general" → answer questions, calculations, information
- "get-time" → time queries
- "get-date" → date queries
- "get-day" → day queries
- "weather-show" → weather/temperature queries
- "calculator-open" → math calculations
- "youtube-search" → search YouTube (only if "youtube" mentioned)
- "youtube-play" → open YouTube homepage
- "google-search" → search Google (only if "google" or "search" mentioned)
- "facebook-open" | "instagram-open" | "linkedin-open" → social media

EXAMPLES:

User: what time is it
{"type":"get-time","userInput":"what time is it","response":"The current time is 2:30 PM"}

User: what's 19 times 17
{"type":"calculator-open","userInput":"19 times 17","response":"The result is 323"}

User: what's the weather in Delhi
{"type":"weather-show","userInput":"weather in Delhi","response":"The weather in Delhi is sunny with 28°C temperature"}

User: search youtube for music
{"type":"youtube-search","userInput":"music","response":"Searching YouTube for music"}

User: open facebook
{"type":"facebook-open","userInput":"facebook","response":"Opening Facebook"}

User: who is the prime minister of India
{"type":"general","userInput":"who is PM of India","response":"The Prime Minister of India is Narendra Modi"}

NOW RESPOND:

User: ${command}
`;

    const result = await axios.post("http://localhost:11434/api/generate", {
      model: "qwen2.5:1.5b",
      prompt: prompt,
      stream: false
    });

    const raw = result.data.response.trim();

    console.log("RAW OLLAMA:", raw);

    let parsed;

try {
  // 🔥 EXTRACT JSON FROM RESPONSE
  const jsonMatch = raw.match(/\{[^}]*\}/);

  if (jsonMatch) {
    parsed = JSON.parse(jsonMatch[0]);
  } else {
    throw new Error("No JSON found");
  }

} catch (err) {
  console.log("❌ JSON PARSE FAILED:", raw);

  // 🔥 SMART FALLBACK INTENT DETECTION
const lowerRaw = raw.toLowerCase();
const lowerCommand = command.toLowerCase();

let detectedType = "general";

// 🔥 CHECK MODEL OUTPUT
if (lowerRaw.includes("youtube")) {
  detectedType = "youtube-search";
} else if (lowerRaw.includes("google")) {
  detectedType = "google-search";
}

// 🔥 FALLBACK TO USER COMMAND (CRITICAL)
else if (lowerCommand.includes("youtube")) {
  detectedType = "youtube-search";
} else if (lowerCommand.includes("google")) {
  detectedType = "google-search";
}

parsed = {
  type: detectedType,
  userInput: command,
  response: raw.slice(0, 100)
};
}

    return parsed;

  } catch (error) {
    console.log("OLLAMA ERROR:", error);

    throw error; // 🔥 IMPORTANT (for fallback)
  }
};

export default ollamaResponse;