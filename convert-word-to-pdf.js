const https = require('https');

function parseMultipart(buf, boundary) {
  const parts = [];
  const sep   = Buffer.from('--' + boundary);
  let start   = buf.indexOf(sep) + sep.length + 2;
  while (start < buf.length) {
    const end = buf.indexOf(sep, start);
    if (end === -1) break;
    const part      = buf.slice(start, end - 2);
    const headerEnd = part.indexOf('\r\n\r\n');
    const headers   = part.slice(0, headerEnd).toString();
    const data      = part.slice(headerEnd + 4);
    const nameMatch = headers.match(/name="([^"]+)"/);
    const fileMatch = headers.match(/filename="([^"]+)"/);
    parts.push({ name: nameMatch?.[1], filename: fileMatch?.[1], data });
    start = end + sep.length + 2;
  }
  return parts;
}

function httpsReq(urlStr, options = {}, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const req = https.request(url, options, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function ccAPI(method, path, payload, apiKey) {
  const body = payload ? Buffer.from(JSON.stringify(payload)) : null;
  return httpsReq('https://api.cloudconvert.com' + path, {
    method,
    headers: {
      'Authorization': 'Bearer ' + apiKey,
      'Content-Type':  'application/json',
      ...(body ? { 'Content-Length': body.length } : {}),
    },
  }, body).then(r => ({ status: r.status, data: JSON.parse(r.body.toString()) }));
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  const apiKey = process.env.CLOUDCONVERT_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, body: JSON.stringify({ error: 'مفتاح API غير موجود في إعدادات Netlify' }) };
  }

  const ct = event.headers['content-type'] || '';
  const bm = ct.match(/boundary=(.+)/);
  if (!bm) return { statusCode: 400, body: JSON.stringify({ error: 'طلب غير صحيح' }) };

  const buf      = Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8');
  const parts    = parseMultipart(buf, bm[1].trim());
  const filePart = parts.find(p => p.name === 'file');

  if (!filePart?.filename) return { statusCode: 400, body: JSON.stringify({ error: 'لم يتم رفع أي ملف' }) };

  const ext = filePart.filename.split('.').pop().toLowerCase();
  if (!['doc', 'docx'].includes(ext)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'يُقبل فقط ملفات .doc و .docx' }) };
  }

  try {
    // 1. إنشاء مهمة التحويل
    const jobRes = await ccAPI('POST', '/v2/jobs', {
      tasks: {
        'upload-file':  { operation: 'import/upload' },
        'convert-file': { operation: 'convert', input: 'upload-file', output_format: 'pdf' },
        'export-file':  { operation: 'export/url', input: 'convert-file' },
      },
    }, apiKey);

    if (jobRes.status !== 201) throw new Error('فشل إنشاء مهمة التحويل');

    const job        = jobRes.data.data;
    const uploadTask = job.tasks.find(t => t.name === 'upload-file');
    const uploadUrl  = uploadTask.result.form.url;
    const uploadParams = uploadTask.result.form.parameters;

    // 2. رفع الملف
    const b2 = '----Boundary' + Date.now();
    let formParts = '';
    for (const [k, v] of Object.entries(uploadParams)) {
      formParts += `--${b2}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
    }
    const fileHeader = `--${b2}\r\nContent-Disposition: form-data; name="file"; filename="${filePart.filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`;
    const uploadBody = Buffer.concat([
      Buffer.from(formParts + fileHeader),
      filePart.data,
      Buffer.from(`\r\n--${b2}--`),
    ]);

    await httpsReq(uploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${b2}`, 'Content-Length': uploadBody.length },
    }, uploadBody);

    // 3. انتظار اكتمال التحويل
    let finished = null;
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, 2000));
      const check  = await ccAPI('GET', `/v2/jobs/${job.id}`, null, apiKey);
      const status = check.data.data.status;
      if (status === 'finished') { finished = check.data.data; break; }
      if (status === 'error')    throw new Error('فشل التحويل في CloudConvert');
    }

    if (!finished) throw new Error('انتهت مهلة التحويل');

    // 4. تنزيل الملف
    const exportTask = finished.tasks.find(t => t.name === 'export-file');
    const fileUrl    = exportTask.result.files[0].url;
    const dlRes      = await httpsReq(fileUrl, { method: 'GET' });
    const baseName   = filePart.filename.replace(/\.[^.]+$/, '');

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${baseName}.pdf"`,
        'Access-Control-Allow-Origin': '*',
      },
      body: dlRes.body.toString('base64'),
      isBase64Encoded: true,
    };

  } catch (err) {
    console.error('Error:', err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message || 'حدث خطأ غير متوقع' }) };
  }
};
