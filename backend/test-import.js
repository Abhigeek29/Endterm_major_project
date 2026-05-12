import { createRequire } from "module";

const require = createRequire(import.meta.url);

// Test CommonJS require
console.log("Testing CommonJS require...");
const pdfParse = require("pdf-parse");
console.log("Type:", typeof pdfParse);
console.log("Keys:", Object.keys(pdfParse));
console.log("Has default?", pdfParse.default);
console.log("Default type:", typeof pdfParse.default);

// Check if it's the actual function
if (typeof pdfParse === "function") {
  console.log("pdfParse IS the function");
} else if (typeof pdfParse.default === "function") {
  console.log("pdfParse.default IS the function");
} else if (typeof pdfParse.PDFParse === "function") {
  console.log("pdfParse.PDFParse IS the function");
} else {
  console.log("Checking all properties...");
  for (const key in pdfParse) {
    console.log(`  ${key}:`, typeof pdfParse[key]);
  }
}
