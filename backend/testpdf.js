import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { PDFParse } = require("pdf-parse");
import fs from "fs";

const buffer = fs.readFileSync("./test.pdf");
const parser = new PDFParse({ data: buffer });
const result = await parser.getText();
console.log("EXTRACTED TEXT LENGTH:", result.text.length);
console.log("FIRST 500 CHARS:", result.text.slice(0, 500));