const fs = require('node:fs');
const path = require('node:path');

const gradleFile = path.join(
  __dirname,
  '..',
  'node_modules',
  'onnxruntime-react-native',
  'android',
  'build.gradle',
);

if (!fs.existsSync(gradleFile)) {
  console.log('[onnx] native package not installed; skipping Gradle compatibility patch');
  process.exit(0);
}

const source = fs.readFileSync(gradleFile, 'utf8');
const legacy = 'if (VersionNumber.parse(REACT_NATIVE_VERSION) < VersionNumber.parse("0.71")) {';
const fixed = 'def rnVersionParts = REACT_NATIVE_VERSION.split("\\\\.")\n  if (rnVersionParts[0].toInteger() == 0 && rnVersionParts[1].toInteger() < 71) {';

if (source.includes(fixed)) {
  console.log('[onnx] Gradle 9 compatibility patch already applied');
  process.exit(0);
}

if (!source.includes(legacy)) {
  console.error('[onnx] expected Gradle compatibility line was not found');
  process.exit(1);
}

fs.writeFileSync(gradleFile, source.replace(legacy, fixed));
console.log('[onnx] applied Gradle 9 compatibility patch');
