// netlify/functions/convert-pdf-to-word.js
// Serverless function: PDF → Word (.docx)
// Uses LibreOffice headless or pdf2docx (Python) as fallback

const { execSync } = require('child_process');
const fs   = require('fs');
const path = require('path');
const os   = require('os');

function parseMultipart(body, boundary) {
  const parts = [];
  const boundaryBuf = Buffer.from('--' + boundary);
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'base64');

  let start = buf.indexOf(boundaryBuf) + boundaryBuf.length + 2;

  while (start < buf.length) {
    const end = buf.indexOf(boundaryBuf, start);
    if (end === -1) break;

    const part     = buf.slice(start, end - 2);
    const headerEnd = part.indexOf('\r\n\r\n');
    const headers   = part.slice(0, headerEnd).toString();
    const data      = part.slice(headerEnd + 4);

    const nameMatch = headers.match(/name="([^"]+)"/);
    const fileMatch = headers.match(/filename="([^"]+)"/);

    parts.push({ name: nameMatch?.[1], filename: fileMatch?.[1], data });
    start = end + boundaryBuf.length + 2;
  }
  return parts;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  const contentType   = event.headers['content-type'] || '';
  const boundaryMatch = contentType.match(/boundary=(.+)/);
  if (!boundaryMatch) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Missing multipart boundary' }) };
  }

  const boundary = boundaryMatch[1].trim();
  const bodyBuf  = Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8');
  const parts    = parseMultipart(bodyBuf, boundary);

  const filePart = parts.find(p => p.name === 'file');
  if (!filePart || !filePart.filename) {
    return { statusCode: 400, body: JSON.stringify({ error: 'No file uploaded' }) };
  }

  if (!filePart.filename.toLowerCase().endsWith('.pdf')) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Only PDF files are supported' }) };
  }

  const tmpDir     = fs.mkdtempSync(path.join(os.tmpdir(), 'conv-'));
  const inputPath  = path.join(tmpDir, 'input.pdf');
  const outputPath = path.join(tmpDir, 'input.docx');

  try {
    fs.writeFileSync(inputPath, filePart.data);

    // Strategy 1: LibreOffice
    let converted = false;
    try {
      execSync(
        `libreoffice --headless --convert-to docx --outdir "${tmpDir}" "${inputPath}"`,
        { timeout: 55000, stdio: 'pipe' }
      );
      converted = fs.existsSync(outputPath);
    } catch (_) {}

    // Strategy 2: pdf2docx (Python pip package)
    if (!converted) {
      try {
        execSync(
          `python3 -c "from pdf2docx import Converter; cv=Converter('${inputPath}'); cv.convert('${outputPath}'); cv.close()"`,
          { timeout: 55000, stdio: 'pipe' }
        );
        converted = fs.existsSync(outputPath);
      } catch (_) {}
    }

    // Strategy 3: unoconv fallback
    if (!converted) {
      execSync(`unoconv -f docx -o "${outputPath}" "${inputPath}"`, { timeout: 55000, stdio: 'pipe' });
      converted = fs.existsSync(outputPath);
    }

    if (!converted || !fs.existsSync(outputPath)) {
      throw new Error('Conversion produced no output file');
    }

    const docxBuf = fs.readFileSync(outputPath);
    const baseName = path.basename(filePart.filename, '.pdf');

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${baseName}.docx"`,
      },
      body: docxBuf.toString('base64'),
      isBase64Encoded: true,
    };

  } catch (err) {
    console.error('Conversion error:', err);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'فشل تحويل الملف. تأكد من صحة الملف وحاول مجدداً.' }),
    };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
};
