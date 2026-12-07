import http from 'node:http';
import path from 'node:path';
import { mkdir, readFile, stat } from 'node:fs/promises';
import Database from 'better-sqlite3';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const ROOT = path.resolve('dist');
await mkdir(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'museum.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS fish_versions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER, title TEXT NOT NULL, reason TEXT NOT NULL,
 head TEXT NOT NULL, body TEXT NOT NULL, tail TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS submissions (
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL,
 image_data TEXT NOT NULL, created_at TEXT NOT NULL
);`);
const insertFish = db.prepare('INSERT INTO fish_versions(parent_id,title,reason,head,body,tail,created_at) VALUES(@parent_id,@title,@reason,@head,@body,@tail,@created_at)');
const insertSubmission = db.prepare('INSERT INTO submissions(title,description,image_data,created_at) VALUES(@title,@description,@image_data,@created_at)');
const limit = 8 * 1024 * 1024;
function send(res, status, data, type='application/json; charset=utf-8') { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); res.end(type.startsWith('application/json') ? JSON.stringify(data) : data); }
async function body(req) {
  let raw='';
  for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > limit) throw Object.assign(new Error('请求内容过大（最大 8 MB）'), { status: 413 }); }
  try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('无效的 JSON 内容'), { status: 400 }); }
}
const clean = (v, max=2000) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const colors = v => /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#e68b54';
const server = http.createServer(async (req,res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin':'*', 'access-control-allow-methods':'GET,POST,OPTIONS', 'access-control-allow-headers':'content-type,authorization' }); return res.end(); }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api/health' && req.method === 'GET') return send(res,200,{ok:true});
    if (url.pathname === '/api/fish' && req.method === 'GET') return send(res,200,db.prepare('SELECT * FROM fish_versions ORDER BY id DESC LIMIT 100').all());
    if (url.pathname === '/api/fish' && req.method === 'POST') {
      const x=await body(req), title=clean(x.title,100), reason=clean(x.reason,1000);
      if (!title || !reason) return send(res,400,{error:'请填写作品名和创作原因。'});
      const info=insertFish.run({parent_id:Number.isInteger(x.parent_id)?x.parent_id:null,title,reason,head:colors(x.head),body:colors(x.body),tail:colors(x.tail),created_at:new Date().toISOString()});
      return send(res,201,db.prepare('SELECT * FROM fish_versions WHERE id=?').get(info.lastInsertRowid));
    }
    if (url.pathname === '/api/submissions' && req.method === 'GET') return send(res,200,db.prepare('SELECT id,title,description,image_data,created_at FROM submissions ORDER BY id DESC LIMIT 100').all());
    if (url.pathname === '/api/submissions' && req.method === 'POST') {
      const x=await body(req), title=clean(x.title,100), description=clean(x.description,1500), image=clean(x.image_data,7_000_000);
      if (!title || !description || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)) return send(res,400,{error:'请填写作品名称、介绍，并上传 PNG、JPG、WebP 或 GIF 图片。'});
      const info=insertSubmission.run({title,description,image_data:image,created_at:new Date().toISOString()});
      return send(res,201,db.prepare('SELECT id,title,description,image_data,created_at FROM submissions WHERE id=?').get(info.lastInsertRowid));
    }
    if (url.pathname === '/api/migrate' && req.method === 'POST') {
      if (!process.env.MUSEUM_MIGRATION_TOKEN || req.headers.authorization !== `Bearer ${process.env.MUSEUM_MIGRATION_TOKEN}`) return send(res,401,{error:'迁移凭证无效'});
      const x=await body(req); let fish=0, submissions=0;
      const tx=db.transaction(() => {
        for (const f of (Array.isArray(x.fish)?x.fish:[]).slice(0,1000)) { if (!clean(f.title,100)) continue; insertFish.run({parent_id:Number.isInteger(f.parent_id)?f.parent_id:null,title:clean(f.title,100),reason:clean(f.reason,1000)||'（从原站迁移）',head:colors(f.head),body:colors(f.body),tail:colors(f.tail),created_at:clean(f.created_at,40)||new Date().toISOString()}); fish++; }
        for (const p of (Array.isArray(x.submissions)?x.submissions:[]).slice(0,1000)) { if (!clean(p.title,100)||!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p.image_data||'')) continue; insertSubmission.run({title:clean(p.title,100),description:clean(p.description,1500)||'（从原站迁移）',image_data:clean(p.image_data,7_000_000),created_at:clean(p.created_at,40)||new Date().toISOString()}); submissions++; }
      }); tx(); return send(res,200,{ok:true,fish,submissions});
    }
    if (url.pathname.startsWith('/api/')) return send(res,404,{error:'API 路由不存在'});
    let file=path.resolve(ROOT, '.'+decodeURIComponent(url.pathname));
    if (!file.startsWith(ROOT+path.sep) && file!==ROOT) return send(res,403,{error:'Forbidden'});
    try { if ((await stat(file)).isDirectory()) file=path.join(file,'index.html'); } catch { file=path.join(ROOT,'index.html'); }
    try {
      const data=await readFile(file), ext=path.extname(file);
      const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
      res.writeHead(200,{'content-type':types[ext]||'application/octet-stream','cache-control':ext==='.html'?'no-cache':'public, max-age=3600'}); res.end(data);
    } catch { send(res,404,'Not found','text/plain; charset=utf-8'); }
  } catch (e) { send(res,e.status||500,{error:e.message||'服务器暂时不可用'}); }
});
server.listen(PORT,'0.0.0.0',()=>console.log(`星万象美术馆运行于 :${PORT}，数据目录 ${DATA_DIR}`));
