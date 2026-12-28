import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const extDir = path.join(rootDir, "extension");
const outDir = path.join(rootDir, "web", "public");
const outZip = path.join(outDir, "khudse-extension.zip");

if (!fs.existsSync(extDir)) {
  console.error(`Extension directory not found: ${extDir}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
if (fs.existsSync(outZip)) {
  fs.rmSync(outZip, { force: true });
}

function shouldExclude(relPosix) {
  const parts = relPosix.split("/");
  if (parts.includes("tests")) return true;
  const base = parts[parts.length - 1];
  if (base === ".DS_Store" || base === ".gitkeep") return true;
  if (base.endsWith(".map")) return true;
  return false;
}

if (process.platform === "win32") {
  // Use .NET ZipFile directly with forced forward-slash entry paths so Chrome
  // extracts cleanly across Windows, macOS, and Linux (avoids Compress-Archive backslashes).
  const psSingleQuote = (s) => `'${s.replace(/'/g, "''")}'`;
  const psScript = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$src = ${psSingleQuote(extDir)}
$dest = ${psSingleQuote(outZip)}
$zip = [System.IO.Compression.ZipFile]::Open($dest, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  Get-ChildItem -Path $src -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($src.Length).TrimStart('\\', '/') -replace '\\\\', '/'
    $parts = $rel -split '/'
    $name = $parts[-1]
    if ($parts -contains 'tests' -or $name -eq '.DS_Store' -or $name -eq '.gitkeep' -or $name.EndsWith('.map')) {
      return
    }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}
`;
  execFileSync("powershell.exe", ["-NoProfile", "-Command", psScript], {
    stdio: "inherit",
  });
} else {
  const allFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(extDir, full).split(path.sep).join("/");
      if (shouldExclude(rel)) continue;
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        allFiles.push(rel);
      }
    }
  }
  walk(extDir);
  execFileSync("zip", ["-q", "-r", outZip, ...allFiles], {
    cwd: extDir,
    stdio: "inherit",
  });
}

const stat = fs.statSync(outZip);
console.log(`Packed extension -> ${outZip} (${(stat.size / 1024).toFixed(1)} KB)`);
