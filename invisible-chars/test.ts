import { isBinaryString, isBinaryBuffer, detectInvisibleChars, cleanText } from "./invisible-chars.js";

// Helper for assertions
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  }
}

async function runTests() {
  console.log("🚀 Starting Extension Tests...\n");

  // Test 1: isBinaryString
  console.log("1. Testing Binary String Detection...");
  assert(isBinaryString("hello \u0000 world") === true, "Null byte string should be detected as binary");
  assert(isBinaryString("hello world") === false, "Normal text string should NOT be detected as binary");
  
  const binaryGarbage = String.fromCharCode(1, 2, 3, 4, 5, 6, 7, 8) + "abc";
  assert(isBinaryString(binaryGarbage) === true, "High density control characters should be detected as binary");
  console.log("   ✅ isBinaryString passed");

  // Test 2: isBinaryBuffer
  console.log("2. Testing Binary Buffer Detection...");
  assert(isBinaryBuffer(Buffer.from("hello \u0000 world")) === true, "Null byte buffer should be detected as binary");
  assert(isBinaryBuffer(Buffer.from("hello world")) === false, "Normal text buffer should NOT be detected as binary");
  
  const binaryBufferGarbage = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 97, 98, 99]);
  assert(isBinaryBuffer(binaryBufferGarbage) === true, "High density control byte buffer should be detected as binary");
  console.log("   ✅ isBinaryBuffer passed");

  // Test 3: detectInvisibleChars
  console.log("3. Testing Invisible Character Detection...");
  const sampleText = "hello \u200Bworld\ufefffoo\u00a0bar";
  const findings = detectInvisibleChars(sampleText);
  
  assert(findings.length === 3, `Expected 3 invisible characters, found ${findings.length}`);
  
  // Find Zero-Width Space
  const zws = findings.find(f => f.name === "Zero-Width Space");
  assert(zws !== undefined, "Zero-Width Space should be detected");
  assert(zws!.line === 1 && zws!.column === 7, `ZWS location incorrect: Line ${zws!.line}, Col ${zws!.column}`);

  // Find BOM
  const bom = findings.find(f => f.name === "BOM / Zero-Width No-Break Space");
  assert(bom !== undefined, "BOM should be detected");
  assert(bom!.line === 1 && bom!.column === 13, `BOM location incorrect: Line ${bom!.line}, Col ${bom!.column}`);
  console.log("   ✅ detectInvisibleChars passed");

  // Test 4: cleanText
  console.log("4. Testing Text Cleaning...");
  const cleaned = cleanText(sampleText);
  assert(cleaned === "helloworldfoobar", `Cleaned text incorrect: ${cleaned}`);
  console.log("   ✅ cleanText passed");

  // Test 5: O(log L) Fast Position Lookup
  console.log("5. Testing Fast Position Lookup performance...");
  const multiLineText = "line1\nline2\nline3\nline4\nline5\n\u200Btest";
  const mlFindings = detectInvisibleChars(multiLineText);
  assert(mlFindings.length === 1, "Should find 1 ZWS in multiline text");
  assert(mlFindings[0].line === 6 && mlFindings[0].column === 1, `ZWS position in multiline text incorrect: Line ${mlFindings[0].line}, Col ${mlFindings[0].column}`);
  console.log("   ✅ Fast Position Lookup passed");

  console.log("\n🎉 All tests passed successfully!");
}

runTests().catch(err => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
