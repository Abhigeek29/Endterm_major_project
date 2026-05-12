import fs from "fs";
import path from "path";
import { PDFParse } from "pdf-parse";

// Test PDF extraction directly
async function testPDFExtraction(pdfPath) {
  console.log("=".repeat(80));
  console.log("Testing PDF extraction for:", pdfPath);
  console.log("=".repeat(80));

  try {
    const buffer = fs.readFileSync(pdfPath);

    console.log("Buffer size:", buffer.length, "bytes");

    // pdf-parse v2 API
    const parser = new PDFParse({ data: buffer });
    const result = await parser.getText();

    console.log("\n--- PDF METADATA ---");
    console.log("Pages:", result.numpages);
    console.log("Info:", JSON.stringify(result.info, null, 2));
    console.log("Text length:", result.text.length, "characters");

    console.log("\n--- FIRST 500 CHARACTERS ---");
    console.log(result.text.substring(0, 500));

    console.log("\n--- LAST 500 CHARACTERS ---");
    console.log(result.text.substring(Math.max(0, result.text.length - 500)));

    console.log("\n--- EXTRACTION SUCCESSFUL ---");
    return result.text;
  } catch (err) {
    console.error("\n!!! PDF EXTRACTION FAILED !!!");
    console.error("Error:", err.message);
    console.error("Stack:", err.stack);
    return null;
  }
}

// Get PDF path from command line argument
const pdfPath = process.argv[2];

if (!pdfPath) {
  console.error("Usage: node test-pdf.js <path-to-pdf>");
  console.error("Example: node test-pdf.js ./uploads/document.pdf");
  process.exit(1);
}

if (!fs.existsSync(pdfPath)) {
  console.error("File not found:", pdfPath);
  process.exit(1);
}

testPDFExtraction(pdfPath).then(() => {
  console.log("\nTest complete.");
});
