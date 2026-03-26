// netlify/functions/convert-word-to-pdf.js
// Serverless function: Word (.docx/.doc) → PDF
// Uses LibreOffice (available on Netlify's build environment via apt)
// or falls back to a Python-based approach with docx2pdf / unoconv

const { execSync, exec } = require('child_process');
const fs   = require('fs');
const path = require('path');
const os   = require('os');

// Parse multipart form-data manually (no external deps needed for basic cases)
function parseMultipart(body, boundary) {
  const parts = [];
  const boundaryBuf = Buffer.from('--' + boundary);
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'base64');

  let start = buf.indexOf(boundaryBuf) + boundaryBuf.length + 2; // skip \r\n

  while (start < buf.length) {
    const end = buf.indexOf(boundaryBuf, start);
    if (end === -1) break;

    const part = buf.slice(start, end - 2); // trim trailing \r\n
    const headerEnd = part.indexOf('\r\n\r\n');
    const headers   = part.slice(0, headerEnd).toString();
    const data      = part.slice(headerEnd + 4);

    const nameMatch = headers.match(/name="([^"]+)"/);
    const fileMatch = headers.match(/filename="([^"]+)"/);

    parts.push({
      name:     nameMatch ? nameMatch[1] : null,
      filename: fileMatch ? fileMatch[1] : null,
      data,
    });

    start = end + boundaryBuf.length + 2;
  }
  return parts;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  const contentType = event.headers['content-type'] || '';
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

  const ext = path.extname(filePart.filename).toLowerCase();
  if (!['.doc', '.docx'].includes(ext)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Only .doc and .docx files are supported' }) };
  }

  const tmpDir   = fs.mkdtempSync(path.join(os.tmpdir(), 'conv-'));
  const inputPath  = path.join(tmpDir, 'input' + ext);
  const outputPath = path.join(tmpDir, 'input.pdf');

  try {
    fs.writeFileSync(inputPath, filePart.data);

    // Try LibreOffice (headless) – available on Netlify
    try {
      execSync(
        `libreoffice --headless --convert-to pdf --outdir "${tmpDir}" "${inputPath}"`,
        { timeout: 55000, stdio: 'pipe' }
      );
    } catch (e) {
      // Fallback: try unoconv
      execSync(`unoconv -f pdf -o "${outputPath}" "${inputPath}"`, { timeout: 55000, stdio: 'pipe' });
    }

    if (!fs.existsSync(outputPath)) {
      throw new Error('Conversion produced no output file');
    }

    const pdfBuf = fs.readFileSync(outputPath);

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${path.basename(filePart.filename, ext)}.pdf"`,
      },
      body: pdfBuf.toString('base64'),
      isBase64Encoded: true,
    };

  } catch (err) {
    console.error('Conversion error:', err);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: 'فشل تحويل الملف. تأكد من صحة الملف وحاول مجدداً.' }),
    };
  } finally {
    // Cleanup
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
};
