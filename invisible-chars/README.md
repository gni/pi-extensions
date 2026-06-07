# invisible-chars

pi agent extension that scans, blocks, and cleans invisible and problematic unicode characters in file reads and user inputs.

## features

detect_weird_chars: scans a file for zero-width spaces, byte order marks, directional isolates, control codes, and other characters that break text matching and compiler pipelines.

clean_file: removes all matched weird characters from a file after creating a backup file with a .bak suffix.

automatic input cleaning: cleans interactive input before it is sent to the agent and pops a notification when changes are made.

binary protection: blocks text reading of compiled binaries, archives, and other raw non-text buffers to prevent context flooding and agent crash loops.

## installation

download the raw extension file directly to your extensions directory:
```bash
mkdir -p ~/.pi/agent/extensions
curl -fsSL https://raw.githubusercontent.com/gni/pi-extensions/main/invisible-chars/invisible-chars.ts -o ~/.pi/agent/extensions/invisible-chars.ts
```
reload the extensions using the pi console:

/reload

## tools registered

detect_weird_chars: scans a file at path and reports all problematic characters.

clean_file: replaces all problematic unicode characters in the target file.

## testing

run compile and execute tests:

npm install
npx tsc
node dist/test.js

## limitations

static binaries: the extension cannot protect against binary content read by processes bypass libraries unless standard api calls go through the agent context tools.

control characters: newline, carriage return, and tab characters are not modified or removed by this extension.
