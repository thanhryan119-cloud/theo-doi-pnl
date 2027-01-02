'use strict';
const GOC = 'https://raw.githubusercontent.com/thanhryan119-cloud/theo-doi-pnl/data/';
const DOC_MOI = 15, SO_TEN = 40;            // mỗi 15 giây đổi một tên file, quay vòng 10 phút (xem day_du_lieu.py)
const $ = s => document.querySelector(s);
const E = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let khoa = null, S = null, P = null, vp = null, tab = 'tt', usd = kho('dv') === 'USD', locCL = '', loiMang = 0, dangTai = false, moRong = new Set();
function kho(k, v) { try { if (v === undefined) return localStorage.getItem(k); v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } return null; }

/* ---------- khoá: chỉ lưu CryptoKey không xuất ra được, không lưu mật khẩu ---------- */
const db = (viec) => new Promise((ok, ko) => {
  const r = indexedDB.open('pnl', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('k');
  r.onerror = () => ko(r.error);
  r.onsuccess = () => { const q = viec(r.result.transaction('k', 'readwrite').objectStore('k')); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); };
});
async function tao(mk, salt) {
  const g = await crypto.subtle.importKey('raw', new TextEncoder().encode(mk), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, g, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function taiGoi(loai) {
  const r = await fetch(`${GOC}${loai}/${Math.floor(Date.now() / 1000 / DOC_MOI) % SO_TEN}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const b = new Uint8Array(await r.arrayBuffer());
  if (new TextDecoder().decode(b.slice(0, 4)) !== 'TDP1') throw new Error('Gói lạ');
  return b;
}
async function giai(b, loai, k) {
  const ro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(20, 32), additionalData: new TextEncoder().encode(loai) }, k, b.slice(32));
  return doiTen(await new Response(new Blob([ro]).stream().pipeThrough(new DecompressionStream('gzip'))).json());
}
/** Tên hiển thị thay cho tên trong số liệu, áp dụng cho cả khoá lẫn giá trị */
const TEN_TAY = 'thanhthanh', DOI_TEN = { 'Lệnh tay': TEN_TAY };
const doiTen = o => typeof o === 'string' ? DOI_TEN[o] ?? o : Array.isArray(o) ? o.map(doiTen) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [DOI_TEN[k] ?? k, doiTen(v)])) : o;

/* ---------- định dạng ---------- */
const so = (x, k = 0) => x == null ? '–' : Number(x).toLocaleString('vi-VN', { minimumFractionDigits: k, maximumFractionDigits: k }).replace('-', '−');
const dau = (x, k = 0) => x == null ? '–' : (x > 0 ? '+' : '') + so(x, k);
const tien = (x, d = false) => { if (x == null) return '–'; const v = usd ? x / 100 : x, k = usd ? 2 : 0; return d ? dau(v, k) : so(v, k); };
const dvt = () => usd ? 'USD' : 'USC';
const lop = x => x > 0 ? 'd' : x < 0 ? 'a' : '';
const T = (x) => `<span class="${lop(x)}">${tien(x, true)}</span>`;
/* Mọi giờ và ngày trên trang là giờ máy chủ MT5 (UTC+0), để khớp với lịch sử lệnh trong MT5. Riêng dòng trạng thái máy dùng giờ Việt Nam. */
const LECH_VN = 7, vn = t => new Date(t + LECH_VN * 36e5);
const hai = n => String(n).padStart(2, '0');
const gio = t => { const d = new Date(t); return `${hai(d.getUTCHours())}:${hai(d.getUTCMinutes())}`; };
const ngay = t => { const d = new Date(t); return `${hai(d.getUTCDate())}/${hai(d.getUTCMonth() + 1)}`; };  // mốc ngày máy chủ (UTC)
const ngayGio = t => { const d = new Date(t); return `${hai(d.getUTCDate())}/${hai(d.getUTCMonth() + 1)} ${gio(t)}`; };
const gioVN = t => { const d = vn(t); return `${hai(d.getUTCDate())}/${hai(d.getUTCMonth() + 1)} ${hai(d.getUTCHours())}:${hai(d.getUTCMinutes())} giờ VN`; };
const GHI_GIO = 'Giờ MT5; giờ Việt Nam cộng thêm 7 tiếng';
const pf = x => x == null ? '–' : x >= 999 ? '∞' : so(x, 2);
const phut = m => m == null ? '–' : m < 120 ? so(m) + ' ph' : so(m / 60, 1) + ' giờ';
const gon = v => { const a = Math.abs(v); return a >= 1e4 ? so(v / 1e3, a % 1000 ? 1 : 0) + 'K' : so(v, a < 10 && v % 1 ? 1 : 0); };
let MAGIC = {};   // tên -> magic (từ phần thống kê)
const tenTho = s => { s = String(s); const m = MAGIC[s]; return m && !s.includes(m) ? `${s} · ${m}` : s; };
const ten = s => E(tenTho(s));
const KIEU = { luoi: 'Lưới', tay: 'Tay', scalp: 'Lướt sóng', xu_huong: 'Xu hướng', lich: 'Theo lịch' };

/* ---------- biểu đồ SVG ---------- */
const HINH = [];
function vach(a, b, n = 4) {
  const r = (b - a) || 1, p = 10 ** Math.floor(Math.log10(r / n)), s = [1, 2, 5, 10].map(x => x * p).find(x => r / x <= n + 1.5) || 10 * p, o = [];
  for (let v = Math.ceil(a / s) * s; v <= b + s * 1e-6; v += s) o.push(Math.abs(v) < s * 1e-6 ? 0 : v);
  return o;
}
const rongMan = () => Math.min(innerWidth, 1180);
/** Đường theo thời gian. o: {cao, nhanX, so, ngang:[{v,chu}], khongSo0, dau} */
function duong(d, o = {}) {
  if (!d || d.length < 2) return '<p class="ghi">Chưa đủ số liệu để vẽ.</p>';
  const W = Math.max(330, o.nua && innerWidth > 820 ? rongMan() / 2 - 60 : rongMan() - 66), H = o.cao || 230, L = 52, R = 14, tr = 12, day = 24;
  let ys = d.map(p => p[1]).concat((o.ngang || []).map(n => n.v)); if (!o.khongSo0) ys.push(0);
  let a = Math.min(...ys), b = Math.max(...ys); const le = (b - a || 1) * .06; a -= le; b += le;
  const x0 = d[0][0], x1 = d[d.length - 1][0], X = t => L + (t - x0) / (x1 - x0 || 1) * (W - L - R), Y = v => tr + (b - v) / (b - a) * (H - tr - day);
  let s = '';
  for (const v of vach(a, b)) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v === 0 && !o.khongSo0 ? '--truc' : '--luoi'})"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${gon(v)}</text>`;
  const n = W < 500 ? 5 : 9, bx = [.25, .5, 1, 2, 3, 4, 6, 12, 24, 48, 72, 168, 336, 720, 1440, 2880].map(g => g * 36e5).find(g => (x1 - x0) / g <= n) || (x1 - x0) / n, le7 = 0;
  for (let t = Math.ceil((x0 + le7) / bx) * bx - le7; t <= x1; t += bx) s += `<text x="${Math.min(W - R - 14, Math.max(L + 14, X(t)))}" y="${H - 4}" text-anchor="middle">${o.nhanX(t)}</text>`;
  const diem = d.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('L');
  const y0 = Y(o.khongSo0 ? a : 0);
  s += `<path d="M${X(x0)},${y0}L${diem}L${X(x1)},${y0}Z" fill="var(--s1)" opacity=".1"/>`;
  for (const g of o.ngang || []) s += `<line x1="${L}" x2="${W - R}" y1="${Y(g.v)}" y2="${Y(g.v)}" stroke="var(--phu)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${L + 4}" y="${Y(g.v) - 5}">${E(g.chu)}</text>`;
  s += `<path d="M${diem}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${X(x1)}" cy="${Y(d[d.length - 1][1])}" r="4.5" fill="var(--s1)" stroke="var(--mat)" stroke-width="2"/>`;
  const id = HINH.push({ kieu: 'd', d, X, Y, tr, H, day, o, W }) - 1;
  return `<svg viewBox="0 0 ${W} ${H}" data-h="${id}" role="img" aria-label="${E(o.ten || 'Biểu đồ đường')}">${s}<g class="tro"></g></svg>`;
}
/** Cột quanh mốc 0. d: [nhãn, giá trị, chú thích] */
function cot(d, o = {}) {
  const W = Math.max(330, o.nua && innerWidth > 820 ? rongMan() / 2 - 60 : rongMan() - 66), H = o.cao || 210, L = 52, R = 6, tr = 12, day = 24;
  let a = Math.min(0, ...d.map(p => p[1])), b = Math.max(0, ...d.map(p => p[1])); if (a === b) b = 1; const le = (b - a) * .05; if (a < 0) a -= le; b += le;
  const Y = v => tr + (b - v) / (b - a) * (H - tr - day), buoc = (W - L - R) / d.length, w = Math.min(24, Math.max(3, buoc - Math.max(2, buoc * .25)));
  let s = '';
  for (const v of vach(a, b)) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v ? '--luoi' : '--truc'})"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${gon(v)}</text>`;
  const nhay = Math.ceil(d.length / (W < 500 ? 7 : 14));
  d.forEach((p, i) => {
    const x = L + buoc * (i + .5), y = Y(p[1]), h = Math.abs(y - Y(0)), r = Math.min(4, h, w / 2), l = x - w / 2, e = x + w / 2, z = Y(0), k = p[1] >= 0 ? 1 : -1;
    if (h > .3) s += `<path d="M${l},${z}V${y + k * r}Q${l},${y} ${l + r},${y}H${e - r}Q${e},${y} ${e},${y + k * r}V${z}Z" fill="var(${o.mau || (p[1] >= 0 ? '--duong' : '--am')})"/>`;
    if (i % nhay === 0) s += `<text x="${x}" y="${H - 4}" text-anchor="middle">${E(p[0])}</text>`;
    s += `<rect x="${L + buoc * i}" y="${tr}" width="${buoc}" height="${H - tr - day}" fill="transparent" data-t="${E(p[2] || p[0] + ': ' + dau(p[1]))}"/>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${E(o.ten || 'Biểu đồ cột')}">${s}</svg>`;
}
/** Thanh ngang quanh mốc 0, nhãn số ở đầu thanh */
function ngang(d) {
  if (!d.length) return '';
  const W = Math.max(330, innerWidth > 820 ? rongMan() / 2 - 60 : rongMan() - 66), h = 42, L = 0, le = 74;
  const a = Math.min(0, ...d.map(p => p[1])), b = Math.max(0, ...d.map(p => p[1])), k0 = L + (a < 0 ? le : 4), k1 = W - (b > 0 ? le : 4), X = v => k0 + (v - a) / (b - a || 1) * (k1 - k0), z = X(0);
  let s = '';
  d.forEach((p, i) => {
    const y = i * h + 18, x = X(p[1]), w = Math.abs(x - z), r = Math.min(4, w), k = p[1] >= 0 ? 1 : -1, nh = p[0];
    s += `<text x="0" y="${y - 5}">${E(nh)}</text>`;
    if (w > .3) s += `<path d="M${z},${y}H${x - k * r}Q${x},${y} ${x},${y + r}V${y + 14 - r}Q${x},${y + 14} ${x - k * r},${y + 14}H${z}Z" fill="var(${k > 0 ? '--duong' : '--am'})"/>`;
    s += `<text class="dam" x="${x + k * 6}" y="${y + 11}" text-anchor="${k > 0 ? 'start' : 'end'}">${dau(p[1], usd ? 2 : 0)}</text><rect x="0" y="${y - 18}" width="${W}" height="${h}" fill="transparent" data-t="${E(p[2] || p[0])}"/>`;
  });
  return `<svg viewBox="0 0 ${W} ${d.length * h}" role="img" aria-label="Lãi lỗ theo chiến lược">${s}</svg>`;
}
const tip = $('#tip');
function hienTip(e, chu) { tip.textContent = chu; tip.hidden = false; const w = tip.offsetWidth, x = Math.min(innerWidth - w - 8, Math.max(8, e.clientX - w / 2)); tip.style.left = x + 'px'; tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 16) + 'px'; }
let troCu = null;
function anTip() { tip.hidden = true; if (troCu) troCu.innerHTML = ''; troCu = null; }
document.addEventListener('pointermove', chiTip); document.addEventListener('pointerdown', chiTip);
document.addEventListener('scroll', anTip, { passive: true, capture: true });
function chiTip(e) {
  const t = e.target.closest?.('[data-t]'), v = e.target.closest?.('svg[data-h]');
  if (troCu) { troCu.innerHTML = ''; troCu = null; }
  if (t) return hienTip(e, t.dataset.t);
  if (!v) { tip.hidden = true; return; }
  const h = HINH[v.dataset.h]; if (!h) return;
  const r = v.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * h.W; if (h.kieu === 'n') return troEC(e, v, h, x, (e.clientY - r.top) / r.height * h.H); let lo = 0, hi = h.d.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; h.X(h.d[m][0]) < x ? lo = m : hi = m; }
  const p = Math.abs(h.X(h.d[lo][0]) - x) < Math.abs(h.X(h.d[hi][0]) - x) ? h.d[lo] : h.d[hi];
  troCu = v.querySelector('.tro');
  troCu.innerHTML = `<line x1="${h.X(p[0])}" x2="${h.X(p[0])}" y1="${h.tr}" y2="${h.H - h.day}" stroke="var(--truc)"/><circle cx="${h.X(p[0])}" cy="${h.Y(p[1])}" r="4.5" fill="var(--s1)" stroke="var(--mat)" stroke-width="2"/>`;
  hienTip(e, h.o.chu ? h.o.chu(p) : `${ngayGio(p[0])}  ${h.o.so ? h.o.so(p[1]) : dau(p[1]) + ' ' + dvt()}`);
}

/* ---------- mảnh giao diện ---------- */
const the = (tieu, ghi, ruot, rong) => `<section class="the${rong ? ' rong' : ''}">${tieu ? `<h2>${tieu}</h2>` : ''}${ghi ? `<p class="ghi">${ghi}</p>` : ''}${ruot}</section>`;
const o1 = (nhan, so_, phu = '') => `<div><span>${nhan}</span><b>${so_}</b>${phu ? `<span>${phu}</span>` : ''}</div>`;
let soBang = 0;
const DAU_THE = new Set(['Lãi/lỗ', 'PnL', 'Đã chốt']);   // cột đưa lên góc phải của thẻ trên điện thoại
/* Sắp xếp: bấm tên cột (bấm nữa để đảo chiều). SAP nhớ theo bộ tên cột; KB là các bảng đang vẽ. */
const SAP = {}, KB = [];
const SO_VN = /^[+±]?-?\d[\d.]*(,\d+)?\s*(%|\$|×|h|ph|giờ|lệnh)?$/;
/** Giá trị để so sánh: hàm riêng của cột (c[3]) nếu có, không thì đọc từ chữ trong ô; trống = null, luôn xếp cuối */
function giaTri(c, r) {
  if (c[3]) return c[3](r) ?? null;
  const s = String(c[1](r)).replace(/<[^>]*>/g, '').replace(/−/g, '-').trim();
  if (!s || s === '–') return null; if (s === '∞') return Infinity;
  return SO_VN.test(s) ? parseFloat(s.replace(/[+±.]/g, '').replace(',', '.')) : s;
}
const soSanh = (a, b, g) => a == null || b == null ? (a == null) - (b == null) : g * (typeof a === 'number' && typeof b === 'number' ? (a === b ? 0 : a < b ? -1 : 1) : String(a).localeCompare(String(b), 'vi', { numeric: true }));
const dongTong = r => r.magic === -1 || r.mg === 'T';
function sapBang(cot, d, sx) {
  if (!sx) return d; const c = cot[sx.i], v = new Map(d.map(r => [r, giaTri(c, r)]));
  return d.filter(r => !dongTong(r)).sort((a, b) => soSanh(v.get(a), v.get(b), sx.g)).concat(d.filter(dongTong));
}
const nutChieu = (thuoc, g) => `<button class="chieu" ${thuoc} aria-label="Đảo chiều, đang xếp ${g < 0 ? 'giảm dần' : 'tăng dần'}">${g < 0 ? '↓ Giảm' : '↑ Tăng'}</button>`;
const bang = (cot, d) => { const the = cot.length > 5, id = tab + soBang++, chinh = the ? cot.findIndex(c => DAU_THE.has(c[0])) : -1;
  if (!d.length) return '<p class="ghi">Không có.</p>';
  const khoa_ = cot.map(c => c[0]).join('|'), xepDuoc = d.filter(r => !dongTong(r)).length > 1, k = KB.push({ khoa: khoa_, cot, d }) - 1, sx = xepDuoc ? SAP[khoa_] : null; d = sapBang(cot, d, sx);
  const chon = the && xepDuoc ? `<div class="sx"><label>Xếp theo <select data-sapchon="${k}"><option value="">Mặc định</option>${cot.map((c, i) => c[0] === 'Ẩn' ? '' : `<option value="${i}"${sx?.i === i ? ' selected' : ''}>${c[0]}</option>`).join('')}</select></label>${sx ? nutChieu(`data-sap="${k}.${sx.i}"`, sx.g) : ''}</div>` : '';
  const dau_ = (c, i) => !xepDuoc || c[0] === 'Ẩn' ? c[0] : `<button class="thb" data-sap="${k}.${i}">${c[0]}<i>${sx?.i === i ? (sx.g < 0 ? '↓' : '↑') : ''}</i></button>`;
  const an_ = the && d.length > 8 && !moRong.has(id);
  return `${chon}<div class="cuon${the ? ' tb' : ''}${an_ ? ' it' : ''}"><table><thead><tr>${cot.map((c, i) => `<th class="${c[2] || ''}"${sx?.i === i ? ` aria-sort="${sx.g < 0 ? 'descending' : 'ascending'}"` : ''}>${dau_(c, i)}</th>`).join('')}</tr></thead><tbody>${d.map(r => `<tr>${cot.map((c, i) => { const v = c[1](r); return `<td class="${c[2] || ''}${i === chinh ? ' pl' : ''}${v === '–' ? ' rong0' : ''}" data-n="${c[0]}">${v}</td>`; }).join('')}</tr>`).join('')}</tbody></table>${an_ ? `<button class="them" data-them="${id}">Xem cả ${d.length} dòng</button>` : ''}</div>`; };
/** Chiều đầu tiên khi chọn cột: số thì lớn trước, chữ thì A trước */
const chieuDau = (b, i) => b.d.some(r => !dongTong(r) && typeof giaTri(b.cot[i], r) === 'number') ? -1 : 1;
const gap = (id, chu, ruot) => `<details data-g="${id}"${moRong.has(id) ? ' open' : ''}><summary>${chu}</summary>${ruot}</details>`;
const d2 = v => usd ? v / 100 : v;

/* ---------- số trực tiếp dùng chung ---------- */
function tinh() {
  const k = S.tk; if (!k) return null;
  const pnl = k.von - k.nap, cungNgay = P && P.hom_nay === S.hn;
  let dauNgay = cungNgay ? P.pnl_dau_ngay : null;
  const dg = P ? P.duong_hn.filter(p => p[0] < S.duong[0][0]) : [];
  const dd = cungNgay ? dg.concat(S.duong) : S.duong;
  const goc = dauNgay ?? dd[0][1];
  const noi = k.von - k.so_du;
  const dinh = P ? Math.max(P.tong.dinh_pnl, pnl) : null;
  return { pnl, noi, homNay: dauNgay == null ? null : pnl - dauNgay, soDuDau: k.so_du - S.chot - S.nap_hn, duong: dd.map(p => [p[0], d2(p[1] - goc)]),
    sut: P && P.tong.von_dinh ? Math.max(0, (dinh - pnl) / Math.max(P.tong.von_dinh, k.von) * 100) : null };
}

/* ---------- các thẻ ---------- */
const TAB = { tt: 'Tổng quan', hs: 'Hiệu suất', ea: 'EA', nd: 'Thị trường', dm: 'Portfolio' };
/** Mục chi tiết: đóng sẵn, chỉ dựng nội dung khi mở để trang nhẹ */
const nhom = (id, chu, phu, ve_) => `<details class="nhom rong" data-g="${id}" data-luoi="1"${moRong.has(id) ? ' open' : ''}><summary><b>${chu}</b>${phu ? `<span>${phu}</span>` : ''}</summary><div class="ruotnhom">${moRong.has(id) ? ve_() : ''}</div></details>`;
const dong = (nhan, so_, phu = '') => `<div class="dong"><span>${nhan}${phu ? `<small>${phu}</small>` : ''}</span><b>${so_}</b></div>`;
/* ---------- các kỳ: Hôm nay, 7 ngày, Tháng này, Từ đầu, Tự chọn. Ngày là ngày giao dịch 07:00–07:00, mốc UTC ---------- */
let kyDo = 'all', chonNgay = null, ngayTam = null;   // chonNgay = [từ, đến]; ngayTam: đang gõ, chưa bấm Xem
const NG = 864e5, isoNgay = t => new Date(t).toISOString().slice(0, 10);
/* tien = lãi/lỗ đã chốt theo ngày đóng lệnh, đúng như lịch sử MT5. von = vốn thay đổi trong kỳ, tức gồm cả phần thả nổi tăng giảm.
   % tính trên số dư đầu ngày rồi nối từng ngày, nên nạp/rút không làm sai. */
function motKy(x, ten, tu, den) {
  const n = P.ngay.filter(d => d.ngay < S.hn && d.ngay >= tu && d.ngay <= den && (d.so_du_dau > 0 || d.nap > 0)), nay = den >= S.hn;
  return { ten, tu, den, nay, n, tien: n.reduce((s, q) => s + q.chot, nay ? S.chot : 0), von: nay && x.homNay == null ? null : n.reduce((s, q) => s + q.ca_noi, nay ? x.homNay : 0), pt: (n.reduce((s, q) => s * (1 + q.chot / (q.so_du_dau > 0 ? q.so_du_dau : q.nap)), nay ? 1 + S.chot / x.soDuDau : 1) - 1) * 100 };
}
function cacKy(x) {
  if (!P || x.homNay == null) return { nay: { ten: 'Hôm nay', tu: S.hn, den: S.hn, nay: true, n: [], tien: S.chot, von: x.homNay, pt: S.chot / x.soDuDau * 100 } };
  const dau_ = Math.min(S.hn, ...P.ngay.map(d => d.ngay)), d0 = new Date(S.hn), tg = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1), r = { nay: motKy(x, 'Hôm nay', S.hn, S.hn) };
  if (dau_ < S.hn - 6 * NG) r.d7 = motKy(x, '7 ngày', S.hn - 6 * NG, S.hn);
  if (dau_ < tg) r.thang = motKy(x, 'Tháng này', tg, S.hn);
  r.all = { ...motKy(x, 'Từ đầu', dau_, S.hn), tien: S.tk.so_du - S.tk.nap, von: x.pnl };
  if (chonNgay) { const [a, b] = chonNgay; r.chon = motKy(x, a === b ? ngay(a) : `${ngay(a)}–${ngay(b)}`, a, b); }
  return r;
}
/** Đường PnL luỹ kế từ đầu tới nay, cắt theo kỳ. Trả [thời điểm, PnL từ đầu] */
function chuoiKy(x, r) {
  const t = S.t_so || S.t, het = r.den + NG;
  if (r.tu === S.hn || !P) return x.duong.map(p => [p[0], usd ? p[1] * 100 : p[1]]);
  const sau = P.ngay.filter(d => d.ngay > r.den && d.ngay < S.hn).reduce((s, d) => s + d.ca_noi, 0) + (r.nay ? 0 : x.homNay), cuoi = x.pnl - sau, dau_ = cuoi - r.von;
  return [[r.tu, dau_], ...P.lich_su.filter(p => p[0] > r.tu && p[0] < Math.min(t, het)), [Math.min(t, het), cuoi]].map(p => [p[0], p[1] - dau_]);
}
function duongKy(x, r) {
  const d = chuoiKy(x, r).map(p => [p[0], d2(p[1])]), i = r.tu === S.hn ? 0 : Math.max(0, d.findIndex(p => p[1]) - 1);
  return duong(d.slice(i), { so: v => dau(v, usd ? 2 : 0) + ' ' + dvt(), cao: 210, nhanX: r.den - r.tu < 2 * NG ? gio : q => ngay(q), ten: 'PnL ' + r.ten });
}
/** Sụt từ đỉnh trong kỳ, % trên vốn lúc ở đỉnh. Đáy trong ngày lấy theo phút (cột dd của từng ngày) nếu sâu hơn */
function sutKy(x, r, ma) {
  // Đỉnh của cả lịch sử nằm trong kỳ thì dùng số đo theo phút, để mọi kỳ báo cùng một mức
  if (P && x.sut != null) { const dl = P.lich_su.reduce((a, p) => p[1] > a[1] ? p : a), co = ma === 'all' || dl[0] >= r.tu, day = P.tong.sut_max_luc;
    if (co && r.nay && r.tu !== S.hn) return { nay: x.sut, max: ma === 'all' || day >= dl[0] ? Math.max(P.tong.sut_max_pct, x.sut) : sutDo(x, r).max }; }
  const q = sutDo(x, r); if (P && P.tong.sut_max_luc >= r.tu && P.tong.sut_max_luc < r.den + NG && r.tu !== S.hn && P.lich_su.reduce((a, p) => p[1] > a[1] ? p : a)[0] >= r.tu) q.max = Math.max(q.max, P.tong.sut_max_pct);
  return q;
}
function sutDo(x, r) {
  const nap = t => P ? P.ngay.filter(d => d.ngay <= t).reduce((s, d) => s + d.nap, 0) : S.tk.nap, goc = r.nay ? x.pnl - r.von : x.pnl - x.homNay - P.ngay.filter(d => d.ngay > r.den && d.ngay < S.hn).reduce((s, d) => s + d.ca_noi, 0) - r.von;
  let dinh = -Infinity, von = 1, nay = 0, max = 0;
  for (const [t, v] of chuoiKy(x, r)) { if (v > dinh) { dinh = v; von = goc + v + nap(t); } nay = (dinh - v) / von * 100; max = Math.max(max, nay); }
  for (const d of P ? P.ngay.filter(d => d.ngay >= r.tu && d.ngay <= r.den) : []) { const g = d.so_du_dau > 0 ? d.so_du_dau : d.nap; if (g > 0) max = Math.max(max, -d.dd / g * 100); }
  return { nay, max };
}
/** Lãi/lỗ đã chốt của từng chiến lược trong kỳ; thả nổi hiện tại chỉ để ghi chú */
function nguonKy(r) {
  const o = {}, them = (t, c, n) => { const q = o[t] ||= { t, chot: 0, noi: 0 }; q.chot += c; q.noi += n; };
  for (const d of r.n) for (const [t, v] of Object.entries(d.cl)) them(t, v, 0);
  if (r.nay) for (const [t, c] of Object.entries(S.cl)) them(t, c.chot, c.noi);
  return Object.values(o).map(q => ({ ...q, tong: q.chot })).filter(q => q.chot);
}
/** Từng ngày giao dịch, cũ trước mới sau; dòng hôm nay lấy số trực tiếp. noi = thả nổi lúc hết ngày */
function cacNgay() {
  const x = S.tk && tinh(); let noi = 0;
  const d = P.ngay.filter(r => r.ngay < S.hn).map(r => ({ ...r, noi_cuoi: noi += r.ca_noi - r.chot })), h = P.ngay.find(r => r.ngay === S.hn);
  if (x) d.push({ bien_do: null, vang: null, cl: {}, noi: {}, dd: null, ...h, ngay: S.hn, chot: S.chot, so_lenh: S.so_lenh, nap: S.nap_hn, so_du_dau: x.soDuDau, ca_noi: x.homNay, noi_cuoi: x.noi }); else if (h) d.push({ ...h, noi_cuoi: noi + h.ca_noi - h.chot });
  return d.filter(r => r.so_lenh || Math.abs(r.ca_noi) > 1);
}
const ptNgay = r => { const g = r.so_du_dau > 0 ? r.so_du_dau : r.nap; return g > 0 ? dau(r.chot / g * 100, 2) : '–'; };
/** Bảng gọn từng ngày: 10 ngày gần nhất, đủ cột thì ở tab Hiệu suất */
/** Hoàn phí: 100 lot cent được 8 đô, trả vào sáng hôm sau. Luôn hiện bằng đô. Chỉ là ước tính, không cộng vào lãi/lỗ */
const HOAN_100LOT = 8, hoan = l => so(l / 100 * HOAN_100LOT, 2) + ' $';
/** % trên vốn ban đầu và APR của một kỳ. Từ đầu thì lấy APR của bảng EA để hai nơi báo một số */
function phanVon(R, all) {
  const V = P.ms.von, n = Math.round((R.den - R.tu) / NG) + 1, apr = all ? P.ms.bang.all.find(r => r.magic === -1)?.apr : n >= 7 ? R.tien / V * 100 * 365.25 / n : null;
  return `<div class="so ba">${o1('Lãi/lỗ đã chốt', T(R.tien), R.ten)}${o1('% vốn ban đầu', `<span class="${lop(R.tien)}">${pv(R.tien)}</span>`, `Trên ${tien(V)} ${dvt()}`)}${o1('APR', apr == null ? '–' : `<span class="${lop(apr)}">${dau(apr, 1)}%</span>`, apr == null ? 'Cần từ 7 ngày' : n < 60 ? `Mới ${n} ngày, chưa đáng tin` : 'Quy ra một năm')}</div>`;
}
/** Tổng lot của các lệnh đã đóng từ ngày tu tới ngày den (tính một chiều), tách lệnh vào tay và EA */
function lotKy(tu, den) {
  const o = { tay: 0, ea: 0 };
  for (const [t, l] of Object.entries(P?.ms?.lich || {})) if (+t >= tu && +t <= den) for (const [m, x] of Object.entries(l)) o[m === '0' ? 'tay' : 'ea'] += x[2];
  return { ...o, tong: o.tay + o.ea };
}
function bangNgay() {
  const n = cacNgay().reverse(), het = moRong.has('ngaygon') || n.length <= 10;
  return the('Từng ngày', `Lãi/lỗ là số đã chốt như lịch sử MT5, ${dvt()}. Ngày MT5: 00:00–24:00, tức 07:00 tới 07:00 hôm sau giờ Việt Nam`, bang([['Ngày', r => ngay(r.ngay), '', r => r.ngay], ['Lãi/lỗ', r => T(r.chot)], ['%', ptNgay], ['Lệnh', r => r.so_lenh], ['Tổng lot', r => so(lotKy(r.ngay, r.ngay).tong, 2)], ['Hoàn phí ước tính', r => hoan(lotKy(r.ngay, r.ngay).tong)], ['Thả nổi cuối ngày', r => tien(r.noi_cuoi, true)]], het ? n : n.slice(0, 10)) + (het ? '' : `<button class="themn" data-them="ngaygon">Xem cả ${n.length} ngày</button>`), true);
}
/** Lệnh và chiến lược trong ngày, đặt ở cuối tab Hiệu suất */
function chiTietHomNay() {
  if (!S.tk) return '';
  const k = S.tk, g = S.gia, kq = P?.kq_hn || [], cl = Object.entries(S.cl).map(([t, c]) => ({ t, ...c, tong: c.chot + c.noi })).sort((a, b) => b.tong - a.tong); let h = '';
    h += nhom('mo', 'Lệnh đang mở', `${S.mo.length} lệnh`, () => the('', GHI_GIO, bang([['Chiến lược', r => ten(r.cl)], ['Chiều', r => r.h > 0 ? 'Mua' : 'Bán', 't'], ['Lot', r => so(r.kl, 2)], ['Giá vào', r => so(r.gia, 2)], ['Giá nay', r => so(r.nay, 2)], ['SL', r => r.sl ? so(r.sl, 2) : '–'], ['TP', r => r.tp ? so(r.tp, 2) : '–'], ['Mở lúc', r => ngayGio(r.t), '', r => r.t], ['Lãi/lỗ', r => T(r.tien)]], [...S.mo].sort((a, b) => a.tien - b.tien)), true));
    h += nhom('dong', 'Lệnh đã đóng hôm nay', `${S.so_lenh} lệnh`, () => the('', S.so_lenh > S.lenh.length ? `${S.lenh.length} lệnh gần nhất trong ${S.so_lenh}. ${GHI_GIO}` : GHI_GIO, `<div class="loc"><button data-loc="" aria-pressed="${!locCL}">Tất cả</button>${[...new Set(S.lenh.map(r => r.cl))].map(c => `<button data-loc="${E(c)}" aria-pressed="${locCL === c}">${ten(c)}</button>`).join('')}</div>` + bang([['Đóng lúc', r => gio(r.ra), '', r => r.ra], ['Chiến lược', r => ten(r.cl), 't'], ['Chiều', r => r.h > 0 ? 'Mua' : 'Bán', 't'], ['Lot', r => so(r.kl, 2)], ['Vào', r => so(r.gv, 2)], ['Ra', r => so(r.gr, 2)], ['Giữ', r => phut((r.ra - r.vao) / 6e4), '', r => r.ra - r.vao], ['Đóng bằng', r => E(r.ld), 't'], ['Lãi/lỗ', r => T(r.tien)]], S.lenh.filter(r => !locCL || r.cl === locCL)), true));
    h += nhom('bcl', 'Từng chiến lược hôm nay', `${cl.length} chiến lược`, () => the('', 'PF, lỗ lớn nhất và thả nổi sâu nhất cập nhật 5 phút một lần', bang([['Chiến lược', r => ten(r.t)], ['Lệnh', r => r.n], ['% thắng', r => r.n ? so(r.thang / r.n * 100) : '–'], ['Đã chốt', r => T(r.chot)], ['Thả nổi', r => T(r.noi)], ['Đang mở', r => r.mo], ['Mua', r => so(r.mua, 2)], ['Bán', r => so(r.ban, 2)], ['PF', r => pf(kq.find(q => q.chien_luoc === r.t)?.pf)], ['Lỗ lớn nhất', r => tien(kq.find(q => q.chien_luoc === r.t)?.lo_lon_nhat)], ['Thả nổi sâu nhất', r => tien(kq.find(q => q.chien_luoc === r.t)?.noi_min)]], cl), true));
    h += nhom('rr', 'Nếu giá chạy mạnh', 'Lãi lỗ theo từng mức giá', () => the('', '', ruiRo(), true));
  return h;
}
function ruiRo() {
  const k = S.tk, g = S.gia;
    const mas = [...new Set(S.mo.map(m => m.ma))].map(ma => { const d = S.mo.filter(m => m.ma === ma), t = h => d.filter(m => m.h === h).reduce((s, m) => s + m.kl, 0); return { ma, mua: t(1), ban: t(-1), noi: d.reduce((s, m) => s + m.tien, 0), gt: d.reduce((s, m) => s + m.kl * m.nay * (S.ks?.[ma] || 0), 0) }; });
    const rong = S.mo.filter(m => g && m.ma === g.ma).reduce((s, m) => s + m.h * m.kl, 0);
    let rr = '';
    if (g && g.k) {
      const bd = P?.bien_do, ds = [10, 25, 50].map(v => [v, `${v} $`]); if (bd) ds.push([bd.p50, `${so(bd.p50)} $ (biên độ ngày dự kiến)`], [bd.p90, `${so(bd.p90)} $ (ngày rất mạnh)`]); ds.sort((a, b) => a[0] - b[0]);
      rr = bang([['Mã', r => E(r.ma)], ['Mua', r => so(r.mua, 2)], ['Bán', r => so(r.ban, 2)], ['Ròng', r => dau(r.mua - r.ban, 2)], ['Thả nổi', r => T(r.noi)], ['Giá trị / vốn', r => so(r.gt / k.von, 2) + '×']], mas) + `<h3>Nếu vàng chạy thêm</h3>` + bang([['Mức', r => r[1], '', r => r[0]], ['Giá tăng', r => T(r[0] * rong * g.k)], ['Giá giảm', r => T(-r[0] * rong * g.k)], ['% vốn', r => '±' + so(Math.abs(r[0] * rong * g.k) / k.von * 100, 1) + '%']], ds) + '<p class="ghi" style="margin-top:8px">Tính với lệnh đang mở lúc này. EA lưới mở thêm tầng thì lỗ thật lớn hơn; chưa tính SL/TP.</p>';
    }
  return S.mo.length ? rr : '<p class="ghi">Không có lệnh đang mở.</p>';
}
const loiKhuyen = d => { const M = { 1: 'Sửa ngay', 2: 'Nên làm', 3: 'Cân nhắc' }; return d.map(x => `<div class="lk"><span class="muc m${x.muc}">${M[x.muc]}</span><div><p><b>${ten(x.doi_tuong)}:</b> ${E(x.de_xuat)}</p><p>${E(x.van_de)}</p></div></div>`).join(''); };
/** Việc nên làm: 3 lời khuyên gấp nhất, còn lại bấm để mở */
function nenDeY() {
  const lk = [...P.loi_khuyen].sort((a, b) => a.muc - b.muc), dt = new Set(), nb = lk.filter(q => q.muc < 3 && !dt.has(q.doi_tuong) && dt.add(q.doi_tuong)).slice(0, 3);
  return lk.length ? the('Nên để ý', '', nb.map(q => `<div class="dong viec"><span class="muc m${q.muc}">${ten(q.doi_tuong)}<small>${E(q.de_xuat.split(/(?<=[^\d])\. /).slice(0, 2).join('. ').replace(/\.$/, ''))}.</small></span></div>`).join('') + gap('lk', `Xem cả ${lk.length} lời khuyên và lý do`, loiKhuyen(lk)), true) : '';
}
/* ---------- thị trường: vàng, BTC, Mỹ, Việt Nam ---------- */
let ttChon = 'vang', tinChon = '';
const TT_TIN = { spx: 'my', vni: 'vn' }, TIN_TEN = { my: 'Chứng khoán Mỹ', vn: 'Chứng khoán Việt Nam' }, TT_LE = { vang: 1, vni: 2 };
const TT_SL = { giu: ['Đang giữ', 'd'], dao: ['Đã đảo chiều', 'd'], cho: ['Chờ thêm số liệu', ''], moi: ['Mới', ''], bo: ['Đã bỏ', 'a'] };
const TT_DOI = { giu: 'giữ', dao: 'đảo chiều', cho: 'chờ', bo: 'bỏ' };
const phanTram = (x, k = 2) => `<span class="${lop(x)}">${dau(x, k)}%</span>`;
/** Chỉ nói nghiêng khi mô hình đã hơn tỉ lệ nền trên lịch sử và lệch đủ xa 50% */
const nghieng = m => m.kiem.t >= 2 && Math.abs(m.p - 50) >= 3 ? (m.p > 50 ? 'Nghiêng tăng' : 'Nghiêng giảm') : 'Chưa có lợi thế hướng';
const giaTT = m => m.ma === 'vang' ? S.gia?.bid ?? m.dong : P.ttm.gia?.[m.ma]?.gia ?? m.dong;
const bdTT = m => { const b = P.bien_do, g = m.dong; return m.ma === 'vang' && b ? { p10: b.p10, p50: b.p50, p90: b.p90 } : { p10: m.bd.p10 * g / 100, p50: m.bd.p50 * g / 100, p90: m.bd.p90 * g / 100 }; };
function veTT() {
  const Q = P.ttm; if (!Q?.ds?.length) return '';
  const m = Q.ds.find(q => q.ma === ttChon) || Q.ds[0], b = bdTT(m), le = m.dong < 1000 ? 2 : 0, kt = TT_TIN[m.ma] || m.ma, dv = TT_TIN[m.ma] ? ' điểm' : ' $'; let h = '';
  h += `<section class="the rong"><h2>Các thị trường</h2><p class="ghi">Bấm một thị trường để xem suy luận. % là thay đổi của phiên đã đóng gần nhất.</p><div class="ttk">${Q.ds.map(q => `<button data-tt="${q.ma}" aria-pressed="${q.ma === m.ma}"><span>${E(q.ten)}</span><b>${so(giaTT(q), TT_LE[q.ma] || 0)}</b><small>${phanTram(q.doi1)}</small></button>`).join('')}</div><div class="so ttp">${(Q.phu || []).map(q => o1(E(q.ten), so(q.gia, q.gia > 1000 ? 0 : 2), `${dau(q.doi1, q.gia > 1000 ? 0 : 2)} phiên trước, ${dau(q.doi5, q.gia > 1000 ? 0 : 2)} trong 5 phiên`)).join('')}</div>${Q.loi?.length ? `<p class="ghi nap">Chưa tính được: ${E(Q.loi.join('; '))}</p>` : ''}</section>`;
  const giu = m.sl.filter(s => (s.tt === 'giu' || s.tt === 'dao')), dang = giu.filter(s => s.dau), cau = s => s.tt === 'dao' ? `${E(s.y)}. Nhưng lâu nay hay ngược lại, nên tính ${s.dau > 0 ? 'tăng' : 'giảm'}` : E(s.y);
  const ly = dang.length ? dang.map(s => `<div class="dong"><span>${cau(s)}<small>Đúng ${so(s.ti_le, 1)}% trên khoảng ${so(s.n)} lần gần đây</small></span><b class="${lop(s.them)}">${dau(s.them, 1)} điểm %</b></div>`).join('') : `<p>${giu.length ? 'Các suy luận đang giữ không có tín hiệu ở phiên này' : 'Hiện không suy luận nào đủ bằng chứng để dùng'}, nên khả năng tăng bằng tỉ lệ nền.</p>`;
  h += the(`${E(m.ten)}: phiên kế tiếp`, `Lập sau khi đóng phiên ${ngay(m.ngay)}, giá đóng ${so(m.dong, TT_LE[m.ma] || le)}${m.chot === false ? '. Tạm tính, chốt khi các thị trường cùng ngày đóng cửa' : ''}`, `<div class="so">${o1('Khả năng tăng', so(m.p, 1) + '%', `Tỉ lệ nền ${so(m.nen, 1)}%`)}${o1('Khả năng giảm', so(100 - m.p, 1) + '%', nghieng(m))}${o1('Biên độ dự kiến', so(b.p50, le) + dv, `80% khả năng: ${so(b.p10, le)}–${so(b.p90, le)}`)}${o1('5 / 20 phiên qua', `${phanTram(m.doi5, 1)} / ${phanTram(m.doi20, 1)}`)}</div><div class="thanh moc ttl" role="img" aria-label="Khả năng tăng ${so(m.p)}%"><i style="width:${m.p}%"></i><u style="left:${m.nen}%"></u></div><p class="ghi">Vạch đứng là tỉ lệ nền: số phiên tăng xưa nay. ${m.kiem.t >= 2 ? `Trên ${so(m.kiem.n)} phiên kiểm lại, cách này hơn tỉ lệ nền.${m.kiem.tu_mo == null ? '' : ` Nhưng lợi thế đó chủ yếu nằm sẵn trong giá mở cửa: nếu tính từ lúc mở cửa thì chỉ đúng ${so(m.kiem.tu_mo)}% số phiên có nghiêng.`}` : `Trên ${so(m.kiem.n)} phiên kiểm lại, cách này chưa hơn tỉ lệ nền, nên đừng dựa vào để chọn hướng. Biên độ thì đáng tin hơn: vùng 80% chứa ${so(m.bd.phu)}% số phiên.`}</p>`, true);
  h += the('Vì sao', 'Các suy luận đang được giữ và đẩy khả năng tăng lên hay xuống', ly, false);
  h += the(`${E(m.ten)} 90 phiên`, 'Giá đóng cửa', duong(m.duong, { nhanX: ngay, khongSo0: 1, nua: 1, cao: 200, ten: 'Giá ' + E(m.ten), so: q => so(q, le) }));
  h += veTin(kt, m);
  h += nhom('ttsl' + m.ma, `Theo dõi suy luận ${E(m.ten)}`, `${giu.length} đang giữ, ${m.sl.filter(s => s.tt === 'bo').length} đã bỏ`, () => the('Từng suy luận', 'Chấm lại sau mỗi phiên, phiên gần đây nặng hơn. Còn đúng thì giữ, hết đúng thì bỏ, sai đều thì đảo chiều.', bang([['Suy luận', r => E(r.ten), 'w'], ['Trạng thái', r => `<span class="${TT_SL[r.tt][1]}">${TT_SL[r.tt][0]}</span>`, 't'], ['Đúng', r => so(r.ti_le, 1) + '%', '', r => r.ti_le], ['Số lần', r => so(r.n), '', r => r.n], ['Phiên này', r => r.dau ? (r.dau > 0 ? 'Tăng' : 'Giảm') : 'Không có', 't']], m.sl), true)
    + the('Thay đổi trong 60 phiên', '', m.doi.length ? bang([['Ngày', r => ngay(r.ngay), '', r => r.ngay], ['Suy luận', r => E(r.ten), 'w'], ['Đổi', r => `${TT_DOI[r.tu]} → ${TT_DOI[r.den]}`, 't']], m.doi) : '<p>Không suy luận nào đổi trạng thái.</p>')
    + the('Chấm dự báo thật', m.nk.tu ? `Ghi trước khi có kết quả, từ phiên ${ngay(m.nk.tu)}` : 'Ghi trước khi có kết quả', m.nk.n ? `<div class="so">${o1('Đã chấm', so(m.nk.n) + ' phiên')}${o1('Đúng hướng', m.nk.n_nghieng ? `${m.nk.dung}/${m.nk.n_nghieng}` : '–', 'Chỉ tính phiên lệch từ 3 điểm %')}${o1('Biên độ trong vùng', `${m.nk.trong}/${m.nk.n}`)}${o1('Chiều tin đúng', m.nk.n_tin ? `${m.nk.dung_tin}/${m.nk.n_tin}` : '–', 'Chưa dùng để tính khả năng')}</div>` + bang([['Phiên', r => ngay(r.ngay), '', r => r.ngay], ['Khả năng tăng', r => so(r.p * 100, 1) + '%', '', r => r.p], ['Kết quả', r => phanTram(r.doi), '', r => r.doi], ['Hướng', r => r.dung == null ? '–' : r.dung ? 'Đúng' : 'Sai', 't'], ['Biên độ', r => r.trong ? 'Trong vùng' : 'Ngoài vùng', 't']], m.nk.ds) : '<p>Chưa phiên nào có kết quả. Dự báo đầu tiên đã ghi, sẽ chấm khi phiên kế tiếp đóng.</p>'));
  return h;
}
function veTin(k, m) {
  const Q = P.ttm, ds0 = tinChon === 'vm' ? 'vm' : k, ds = (Q.tin?.[ds0] || []).filter(r => /^https:\/\//.test(r.l)), t = Q.tom?.[ds0];
  const nut = `<div class="loc"><button data-tin="" aria-pressed="${ds0 === k}">${TIN_TEN[k] || E(m.ten)}</button><button data-tin="vm" aria-pressed="${ds0 === 'vm'}">Fed, lạm phát</button></div>`;
  const chu = t?.chu_de?.length ? `<div class="ttcd">${t.chu_de.map(c => `<p><b>${E(c.ten)}</b> (${c.n} tin). ${E(c.y)}</p>`).join('')}</div>` : '';
  return the('Tin tức', `${t ? `24 giờ qua: ${t.n} tin, ${t.len} tít nói tăng, ${t.xuong} tít nói giảm. ` : ''}Tải lúc ${gioVN(Q.tin_luc)}`, nut + chu + (ds.length ? `<div class="tin">${ds.map(r => `<a href="${E(r.l)}" target="_blank" rel="noopener noreferrer"><span>${E(r.td)}</span><small>${E(r.ng)}, ${gioVN(r.t)}${r.cd.length ? ' · ' + E(r.cd.join(', ')) : ''}</small></a>`).join('')}</div>` : '<p>Chưa có tin.</p>') + '<p class="ghi nap">Tít lấy tự động từ Google News. Ảnh hưởng ghi ở trên là thói quen chung của thị trường, không phải phân tích từng bài.</p>', true);
}
/** Phần riêng cho vàng: vùng giá, lịch tin USD, giờ chạy mạnh */
function veVang() {
    const b = P.bien_do, t = P.tt, g = S.gia, dg = P.gia_dong, cung = P.ngay_db === P.hom_nay; let h = '';
    const chay = cung && g?.cao && g.ngay === S.hn ? g.cao - g.thap : null, pc = chay == null ? 0 : Math.min(100, chay / b.p90 * 100);
    const v = [[dg + b.len_p80, 'Vùng xa trên'], [dg + b.len_p50, 'Vùng gần trên'], [dg - b.xuong_p50, 'Vùng gần dưới'], [dg - b.xuong_p80, 'Vùng xa dưới']].map(q => ({ v: q[0], chu: `${q[1]} ${so(q[0])}` }));
    h += the(`Dự kiến ngày ${ngay(P.ngay_db)}`, `Lập từ nến ngày đã đóng, giá đóng ${so(dg, 1)}`, `<div class="so">${o1('Biên độ dự kiến', so(b.p50) + ' $', `80% khả năng: ${so(b.p10)}–${so(b.p90)} $`)}${o1('Hướng', E(P.huong.nghieng))}${o1('Vàng đã chạy', chay == null ? '–' : so(chay) + ' $', chay == null ? '' : so(chay / b.p50 * 100) + '% biên độ dự kiến')}${o1('ATR14', so(b.atr14) + ' $')}</div>${chay == null ? '' : `<div class="thanh"><i class="${chay > b.p90 ? 'x' : chay > b.p50 ? 'v' : ''}" style="width:${pc}%"></i></div><p class="ghi">Thanh đầy là ${so(b.p90)} $ (ngày rất mạnh).</p>`}
    <ul><li>Vùng bán: ${so(dg + b.len_p50)}–${so(dg + b.len_p80)}. Vùng mua: ${so(dg - b.xuong_p80)}–${so(dg - b.xuong_p50)}. Nến H1 đóng ngoài vùng xa thì đứng ngoài.</li><li>Lệnh tay: SL từ ${so(2 * P.atr_m15)} $ trở lên (2 ATR M15)${S.tk && g?.k ? `, lot tối đa ${so(P.cai_dat.rui_ro_moi_lenh_tay_pct / 100 * S.tk.so_du / (2 * P.atr_m15 * g.k), 2)} để mỗi lệnh thua mất ${so(P.cai_dat.rui_ro_moi_lenh_tay_pct)}% số dư` : ''}.</li></ul>`, true);
    let gn = P.gia_hn.slice(); if (g && gn.length && g.t > gn[gn.length - 1][0]) gn.push([g.t, g.bid]);
    h += the('Giá vàng hôm nay và các vùng', 'USD, nến 5 phút. ' + GHI_GIO, duong(gn, { nhanX: gio, khongSo0: 1, ngang: v, cao: 300, ten: 'Giá vàng hôm nay', so: q => so(q, 2) + ' $' }), true);
    const tin = [...P.tin, ...P.tin_sau];
    h += the('Tin USD mạnh và vừa', `Ngày ${ngay(P.ngay_db)} và ngày giao dịch kế tiếp`, (tin.length ? bang([['Giờ VN', r => E(r.gio_vn)], ['Tin', r => E(r.tin), 't w'], ['Mức', r => E(r.muc), 't'], ['Dự báo', r => E(r.du_bao) || '–'], ['Trước', r => E(r.truoc) || '–']], tin) : '<p>Không có tin.</p>') + (P.tin_ghi_chu ? `<p class="ghi">${E(P.tin_ghi_chu)}</p>` : ''));
    h += nhom('tt2', 'Giờ chạy mạnh, mức giá, thống kê hướng', '', () => { let h = '';
    h += the('Giờ vàng chạy mạnh', 'Tổng biên độ nến 5 phút trong mỗi giờ, trung bình 60 ngày, USD. ' + GHI_GIO, cot([...P.gio_soi_dong].sort((a, c) => a.gio_utc - c.gio_utc).map(r => [r.gio_utc + 'h', r.bien_do_tb_1h, `${r.gio_utc}h MT5 (${r.gio_vn}h VN): ${so(r.bien_do_tb_1h)} $`]), { nua: 1, mau: '--s1', ten: 'Biên độ vàng theo giờ' }));
    if (t && t.open) h += the('Thị trường hôm nay', E(t.xu_huong || ''), `<div class="so">${o1('Mở', so(t.open, 1))}${o1('Cao / thấp', `${so(g?.cao ?? t.high, 1)} / ${so(g?.thap ?? t.low, 1)}`)}${o1('RSI14 D1', so(t.rsi14))}${o1('EMA20 / 50 / 200', `${so(t.ema20)} / ${so(t.ema50)} / ${so(t.ema200)}`)}</div>` + bang([['Phiên', r => E(r.phien)], ['Giờ VN', r => E(r.gio_vn)], ['Biên độ', r => so(r.bien_do, 1) + ' $'], ['Đổi', r => dau(r.doi, 1) + ' $']], t.phien || []));
    const doi = s => E(String(s).replace(/hôm nay/g, 'ngày trước').replace('Hôm nay', 'Ngày trước'));
    h += the('Các mức giá', 'Tính từ ngày giao dịch trước', bang([['Mức', r => doi(r.muc)], ['Giá', r => so(r.gia, 1)], ['Cách giá hiện tại', r => dau(r.gia - (g?.bid ?? dg), 1)]], P.muc_gia));
    h += the('Thống kê hướng', `Trên ${so(P.huong.n)} ngày, ${so(P.huong.co_so, 1)}% ngày tăng. Chỉ hiện các điều kiện đang đúng.`, bang([['Điều kiện', r => doi(r.dieu_kien), 'w'], ['Số ngày', r => so(r.n)], ['% ngày sau tăng', r => so(r.len_pct, 1)], ['p', r => so(r.p, 3)], ['Tin cậy', r => r.co_y_nghia ? 'Có' : 'Không']], P.huong.bang.filter(r => r.khop_hom_nay)));
    h += the('Chấm các dự báo trước', `Khi kiểm tra trên ${b.n_kiem_tra} ngày, vùng 80% chứa ${so(b.phu_80_kiem_tra)}% số ngày; sai số trung bình ${so(b.sai_so_mo_hinh)} $`, bang([['Ngày', r => E(r.ngay.slice(8) + '/' + r.ngay.slice(5, 7)), '', r => r.ngay], ['Dự báo $', r => E(r.du_bao)], ['Thực tế $', r => so(r.thuc_te)], ['Trong vùng', r => r.trong_vung ? 'Có' : 'Không'], ['Hướng', r => E(r.dung_huong)]], [...P.cham].sort((a, c) => c.ngay.localeCompare(a.ngay))));
    return h; });
    return h;
}
/* ---------- portfolio giả lập 1 tỷ đồng ---------- */
const DM_MA = ['vn', 'my', 'tp', 'tm', 'vang', 'btc'], DM_NGAN = { vn: 'CK VN', my: 'CK Mỹ', tp: 'Trái phiếu', tm: 'Tiền mặt', vang: 'Vàng', btc: 'BTC' };
const trieu = (x, k = 1) => so(x / 1e6, k), dTrieu = x => `<span class="${lop(Math.round(x / 1e5))}">${dau(x / 1e6, 1)}</span>`, ty = x => so(x / 1e9, 2) + ' tỷ';
const ngayNam = t => t == null ? '–' : `${ngay(t)}/${new Date(t).getUTCFullYear()}`, thangNam = t => { const d = new Date(t); return `${hai(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`; };
function veDM() {
  const Q = P.dm; if (!Q?.ck) return the('Portfolio', '', '<p>Đang chờ bản phân tích có danh mục (khoảng 5 phút).</p>', true);
  const c = Q.ck, q = Q.qua, a = q.dm, tl = c.tai.map(r => so(r.dich)).join(':'); let h = '';
  h += `<section class="the rong"><h2>Chu kỳ mới</h2><p class="ghi">Giả lập, bắt đầu ${ngayNam(c.tu)} với ${ty(c.von)} đồng, tỉ trọng ${tl}. Đơn vị triệu đồng.</p><div class="so">${o1('Giá trị hiện tại', trieu(c.gia_tri), 'triệu đồng')}${o1('Lãi/lỗ', dTrieu(c.lai), phanTram(c.pt))}${o1('Hôm nay', dTrieu(c.ngay1), `7 ngày: ${dau(c.ngay7 / 1e6, 1)}`)}${o1('Sụt sâu nhất', phanTram(c.sut), `Cao ${trieu(c.cao)}, thấp ${trieu(c.thap)}`)}</div>${duong(c.duong.map(p => [p[0], p[1] / 1e6]), { nhanX: ngay, khongSo0: 1, cao: 240, ten: 'Giá trị danh mục chu kỳ mới', ngang: [{ v: c.von / 1e6, chu: 'Vốn ban đầu' }], chu: p => `${ngayNam(p[0])}  ${so(p[1], 1)} triệu` })}</section>`;
  h += the('Từng phần', `Triệu đồng. Cân bằng lại về tỉ trọng gốc ngày ${ngayNam(c.can_lai)}`, bang([['Tài sản', r => E(r.ten), 'w'], ['Vốn', r => trieu(r.von), '', r => r.von], ['Hiện tại', r => trieu(r.gia_tri), '', r => r.gia_tri], ['Lãi/lỗ', r => dTrieu(r.lai), '', r => r.lai], ['%', r => phanTram(r.pt), '', r => r.pt], ['7 ngày', r => dTrieu(r.ngay7), '', r => r.ngay7], ['Tỉ trọng', r => so(r.ty_trong, 1) + '%', '', r => r.ty_trong], ['Lệch gốc', r => dau(Math.round((r.ty_trong - r.dich) * 10) / 10 || 0, 1) + ' điểm', '', r => r.ty_trong - r.dich], ['Giá đầu → nay', r => r.lai_nam != null ? `${so(r.lai_nam, 1)}%/năm` : `${so(r.gia_dau, r.ma === 'btc' ? 0 : 1)} → ${so(r.gia, r.ma === 'btc' ? 0 : 1)}`, '', r => r.pt]], c.tai), true);
  h += `<section class="the rong"><h2>10 năm trước</h2><p class="ghi">Nếu bỏ ${ty(c.von)} từ ${ngayNam(q.tu)} tới ${ngayNam(q.den)}, cùng tỉ trọng, mỗi năm cân bằng lại một lần.</p><div class="so">${o1('Giá trị cuối', ty(a.cuoi), `Lãi ${dau(a.lai)}%`)}${o1('Lãi bình quân năm', phanTram(a.cagr, 1), 'Lãi kép')}${o1('Sụt sâu nhất', phanTram(a.sut, 1), `${thangNam(a.sut_tu)} tới ${thangNam(a.sut_day)}`)}${o1('Tháng có lãi', so(a.thang_lai) + '%', `Biến động ${so(a.bien_dong, 1)}%/năm`)}</div>${duong(q.duong.map(p => [p[0], p[1] / 1e9]), { nhanX: thangNam, khongSo0: 1, cao: 240, ten: 'Giá trị danh mục 10 năm', chu: p => `${ngayNam(p[0])}  ${so(p[1], 2)} tỷ` })}<p class="ghi">Hơn nửa số lãi là nhờ BTC, nhất là năm 2017. Không tính năm 2017 thì còn ${so(q.bo_nam_dau.cagr, 1)}%/năm; bỏ hẳn BTC còn ${so(q.ko_btc.cagr, 1)}%/năm. Không nên lấy ${so(a.cagr, 1)}% làm kỳ vọng cho chu kỳ mới.</p></section>`;
  h += the('Từng năm', 'Lãi lỗ %, đã đổi ra đồng', cot(q.nam.map(r => [String(r.nam), r.dm, `${r.nam}: ${dau(r.dm, 1)}%, cuối năm ${ty(r.cuoi)}`]), { ten: 'Lãi lỗ từng năm của danh mục' }) + bang([['Năm', r => String(r.nam), '', r => r.nam], ['Danh mục', r => `<b>${phanTram(r.dm, 1)}</b>`, '', r => r.dm], ['Cuối năm', r => ty(r.cuoi), '', r => r.cuoi], ['Sụt sâu nhất', r => phanTram(r.sut, 1), '', r => r.sut], ...DM_MA.map(k => [DM_NGAN[k], r => phanTram(r[k], 1), '', r => r[k]])], [...q.nam].reverse()), true);
  h += the('So sánh 10 năm', `Cùng ${ty(c.von)} bỏ vào từng thứ`, bang([['Cách đầu tư', r => E(r.ten), 'w'], ['Giá trị cuối', r => ty(r.cuoi), '', r => r.cuoi], ['Mỗi năm', r => phanTram(r.cagr, 1), '', r => r.cagr], ['Sụt sâu nhất', r => phanTram(r.sut, 1), '', r => r.sut], ['Biến động', r => so(r.bien_dong, 1) + '%', '', r => r.bien_dong]], [{ ten: 'Danh mục, cân bằng mỗi năm', ...a }, { ten: 'Danh mục, không cân bằng', ...q.giu }, { ten: 'Danh mục, bỏ BTC', ...q.ko_btc }, ...q.tai.map(r => ({ ...r, ten: '100% ' + r.ten }))]) + `<p class="ghi">Không cân bằng thì sau 10 năm BTC phình tới ${so(q.cuoi_giu.btc)}% danh mục.</p>`, true);
  h += the('Cách tính', '', `<ul class="dmgt"><li>Chứng khoán VN là VN-Index, chứng khoán Mỹ là S&amp;P 500, chưa gồm cổ tức. Vàng là giá thế giới, không phải SJC. Mỹ, vàng, BTC đổi ra đồng theo tỉ giá từng ngày.</li><li>Trái phiếu ngân hàng tính theo mệnh giá và lãi trái phiếu VietinBank công bố (6,3–8,4%/năm). Giai đoạn trước 11/2017 và 11/2024–11/2026 là ước tính. Chu kỳ mới dùng ${so(Q.lai_tp.at(-1)[1], 1)}%/năm, mức bình quân trái phiếu ngân hàng phát hành tháng 11/2026.</li><li>Tiền mặt qua đêm FlowX giả định ${so(Q.lai_tm, 1)}%/năm cho mọi năm, vì không tìm được mức công bố.</li><li>Chưa trừ thuế, phí mua bán và rủi ro trái phiếu không trả được nợ.</li></ul>`, true);
  return h;
}
const VE = {
  dm: veDM,
  tt() {
    const k = S.tk, x = tinh(), g = S.gia, md = P?.cai_dat.maxdd_muc_tieu_pct || 20, K = cacKy(x), kd = K[kyDo] ? kyDo : 'nay'; let h = '';
    const cungNgay = P && P.hom_nay === S.hn;
    // 1. Hôm nay lãi hay lỗ
    h += `<section class="the rong"><span class="ghi">Lãi/lỗ đã chốt hôm nay (${dvt()})</span><div class="hero ${lop(S.chot)}">${tien(S.chot, true)}</div><span class="ghi">${dau(K.nay.pt, 2)}% số dư đầu ngày${usd ? '' : ', ' + dau(S.chot / 100, 2) + ' USD'}. ${S.so_lenh} lệnh, thắng ${S.so_lenh ? so(S.thang / S.so_lenh * 100) : 0}%</span>
    <div class="so ba">${o1('Đang thả nổi', T(x.noi), `${S.mo.length} lệnh mở`)}${o1('Tính cả thả nổi', x.homNay == null ? '–' : T(x.homNay), cungNgay && P.noi_dau_ngay != null ? 'Đầu ngày thả nổi ' + tien(P.noi_dau_ngay, true) : '')}${o1('Vốn', tien(k.von), 'Số dư ' + tien(k.so_du))}</div>${S.nap_hn ? `<p class="ghi nap">Nạp/rút hôm nay ${tien(S.nap_hn, true)}, không tính vào lãi/lỗ.</p>` : ''}</section>`;
    // 2. Các kỳ: vừa là bảng số, vừa là nút đổi biểu đồ và hai khối bên dưới
    const R = K[kd], tm = ngayTam || chonNgay || [R.tu, R.den], d0 = P ? Math.min(S.hn, ...P.ngay.map(d => d.ngay)) : S.hn, mo_ = moRong.has('chonngay');
    h += `<section class="the rong"><div class="kys" role="group" aria-label="Chọn kỳ, ngày theo MT5">${Object.entries(K).filter(e => e[0] !== 'chon').map(([m, r]) => `<button data-kydo="${m}" aria-pressed="${m === kd}"><span>${r.ten}</span><b class="${lop(r.tien)}">${tien(r.tien, true)}</b><small>${r.pt == null ? '–' : dau(r.pt, 2) + '%'}</small></button>`).join('')}</div>${K.all ? `<div class="kyn"><button data-monc="1" aria-expanded="${mo_}" aria-pressed="${kd === 'chon'}">${kd === 'chon' ? `${R.ten}: <b class="${lop(R.tien)}">${tien(R.tien, true)}</b> (${dau(R.pt, 2)}%)` : 'Chọn từ ngày tới ngày'}</button>${mo_ ? `<div class="kyo"><label>Từ <input type="date" id="tungay" min="${isoNgay(d0)}" max="${isoNgay(S.hn)}" value="${isoNgay(tm[0])}"></label><label>Tới <input type="date" id="denngay" min="${isoNgay(d0)}" max="${isoNgay(S.hn)}" value="${isoNgay(tm[1])}"></label><button data-xemky="1">Xem</button></div>` : ''}</div>` : ''}<p class="ghi">Các số trên là lãi/lỗ đã chốt. Đường dưới là vốn, gồm cả thả nổi${R.von == null ? '' : `: ${tien(R.von, true)} trong kỳ`}.</p>${duongKy(x, R)}${P?.ms ? phanVon(R, kd === 'all') : ''}${P?.ms ? (l => `<div class="so ba">${o1('Tổng lot đã đóng', so(l.tong, 2), 'Hoàn phí ~' + hoan(l.tong))}${o1(TEN_TAY, so(l.tay, 2), 'Hoàn phí ~' + hoan(l.tay))}${o1('Các EA', so(l.ea, 2), 'Hoàn phí ~' + hoan(l.ea))}</div><p class="ghi nap">Hoàn phí ước tính ${HOAN_100LOT} $ cho 100 lot, chưa tính vào lãi/lỗ. Lệnh BTC thực nhận thấp hơn mức này.</p>`)(lotKy(R.tu, R.den)) : ''}<p class="ghi nap">${GHI_GIO}.</p></section>`;
    // EC: mọi đường trên một biểu đồ
    if (P?.ms) h += veEC();
    // 3. Rủi ro trong kỳ
    const su = x.homNay == null ? null : sutKy(x, R, kd), ngayKy = [...R.n.map(d => [d.ngay, d.chot]), ...(R.nay ? [[S.hn, S.chot]] : [])], xau = ngayKy.reduce((a, d) => !a || d[1] < a[1] ? d : a, null), tk_ = kd === 'nay' ? 'hôm nay' : kd === 'all' ? 'từ đầu' : kd === 'chon' ? R.ten : R.ten.toLowerCase();
    const mm = [...new Set(S.mo.map(m => m.ma))].map(ma => { const d = S.mo.filter(m => m.ma === ma), r = d.reduce((s, m) => s + m.h * m.kl, 0), hs = S.ks?.[ma] || 0; return { ma, r, hs, gia: d[0].nay }; });
    const db = mm.map(m => { const vang = g && m.ma === g.ma && P?.bien_do, b = vang ? P.bien_do.p50 : m.gia * .05, v = Math.abs(m.r * m.hs * b); return m.hs ? dong(`${E(m.ma)} ${m.r > 0 ? 'giảm' : 'tăng'} ${vang ? so(b) + ' $' : '5%'}`, v < .5 ? '0' : `<span class="a">${tien(-v, true)}</span>`, `${vang ? 'Một ngày bình thường. ' : ''}Đang ${m.r >= 0 ? 'mua' : 'bán'} ròng ${so(Math.abs(m.r), 2)} lot, mất ${so(v / k.von * 100, 1)}% vốn`) : ''; }).join('');
    const ks = S.mo.filter(m => !m.sl).length;
    h += the('Rủi ro', 'Kỳ: ' + tk_, `${su == null ? '' : `<div class="dong"><span>Sụt sâu nhất trong kỳ<small>${R.nay ? 'Đang' : 'Cuối kỳ'} sụt ${so(su.nay, 1)}% từ đỉnh, giới hạn của bạn ${so(md)}%</small></span><b>${so(su.max, 1)}%</b></div><div class="thanh moc"><i class="${su.nay > md * .8 ? 'x' : su.nay > md * .5 ? 'v' : ''}" style="width:${Math.min(100, su.nay / md * 100)}%"></i><u style="left:${Math.min(100, su.max / md * 100)}%"></u></div>`}${ngayKy.length > 1 ? dong('Ngày chốt lỗ nhất', T(xau[1]), `${ngay(xau[0])}, có ${ngayKy.filter(d => d[1] < 0).length}/${ngayKy.length} ngày lỗ`) : ''}<h3>Lệnh đang mở lúc này</h3>${db}${S.mo.length ? dong('Lệnh không có SL', `${ks}/${S.mo.length}`) : '<p class="ghi">Không có lệnh đang mở.</p>'}${k.ky_quy ? dong('Mức ký quỹ', so(k.muc_kq) + '%') : ''}`);
    // 4. Tiền từ đâu: 5 nguồn lớn nhất, còn lại gộp
    const lon = nguonKy(R).sort((a, b) => Math.abs(b.tong) - Math.abs(a.tong)), top = lon.slice(0, lon.length > 6 ? 5 : 6).sort((a, b) => b.tong - a.tong), con = lon.slice(top.length), ct = con.reduce((s, c) => s + c.tong, 0);
    h += the('Lãi lỗ từ đâu', `Kỳ: ${tk_}. Lãi/lỗ đã chốt, ${dvt()}`, lon.length ? ngang(top.map(c => [tenTho(c.t), d2(c.tong), `Chốt ${tien(c.chot, true)}${R.nay ? `, đang thả nổi ${tien(c.noi, true)}` : ''}`]).concat(con.length ? [[`${con.length} nguồn khác gộp lại`, d2(ct), con.map(c => `${c.t} ${tien(c.tong, true)}`).join('; ')]] : [])) : '<p class="ghi">Không có lệnh nào trong kỳ này.</p>');
    // 5. Lịch và bảng từng ngày
    if (P?.ms) h += the('Lịch lãi/lỗ', `Chỉ lãi/lỗ đã chốt, theo ngày đóng lệnh trên MT5${an.size ? ', không tính EA đã ẩn' : ''}`, veLich(), true);
    if (P) h += bangNgay();
    return h;
  },
  hs() {
    const t = P.tong, x = tinh(), M = P.ms, n = cacNgay(), cls = [...new Set(n.flatMap(r => Object.keys(r.cl)))], tot = n.filter(r => r.chot > 0).length, max = n.reduce((a, r) => r.chot > a.chot ? r : a, n[0]), min = n.reduce((a, r) => r.chot < a.chot ? r : a, n[0]);
    const K = x && cacKy(x), r = K?.all, g = M?.bang.all.find(q => q.magic === -1), it = t.so_ngay < 60; let h = '';
    h += `<section class="the rong"><h2>Từ đầu đến nay</h2><p class="ghi">${so(t.so_lenh)} lệnh trong ${t.so_ngay} ngày, theo lệnh đã đóng, bỏ nạp/rút</p><div class="so">${r ? o1('Lãi/lỗ đã chốt', T(r.tien), `${dau(r.pt, 2)}%, tính cả thả nổi ${tien(r.von, true)}`) : o1('Đã chốt', T(t.tien))}${o1('Sụt sâu nhất', so(t.sut_max_pct, 1) + '%', 'Từ đỉnh vốn' + (t.sut_max_luc ? ', ' + ngayGio(t.sut_max_luc) : ''))}${o1('Profit factor', pf(t.pf), 'Lãi gộp / lỗ gộp')}${o1('Thắng', so(t.ti_le_thang) + '%', `TB thắng ${tien(t.tb_thang)}, thua ${tien(t.tb_thua)}`)}</div>`;
    if (M) h += duongDoi(M.duong[-1]);
    h += (it ? `<p class="ghi">Mới ${t.so_ngay} ngày: chưa đủ để tin các số quy ra năm (Sharpe, APR) nên để trong phần chi tiết.</p>` : `<div class="so">${o1('Sharpe', so(t.sharpe, 2), 'Quy năm')}${g ? o1('APR', so(g.apr, 1) + '%') : ''}</div>`) + '</section>';
    h += nenDeY();
    h += (n.length ? the('Lãi/lỗ từng ngày', `Đã chốt, ${dvt()}. ${tot}/${n.length} ngày lãi; tốt nhất ${ngay(max.ngay)} ${tien(max.chot, true)}; xấu nhất ${ngay(min.ngay)} ${tien(min.chot, true)}`, cot(n.map(r => [ngay(r.ngay), d2(r.chot), `${ngay(r.ngay)}: chốt ${tien(r.chot, true)} ${dvt()}, ${r.so_lenh} lệnh, thả nổi cuối ngày ${tien(r.noi_cuoi, true)}`]), { ten: 'Lãi lỗ từng ngày' }), true) : '');
    h += nhom('ngay', 'Từng ngày, đủ cột và theo chiến lược', `${n.length} ngày`, () => the('Bảng từng ngày', 'Vốn giảm sâu nhất: từ đỉnh trong ngày, đo theo phút', bang([['Ngày', r => ngay(r.ngay), '', r => r.ngay], ['Đã chốt', r => T(r.chot)], ['% số dư', ptNgay], ['Lệnh', r => r.so_lenh], ['Thả nổi cuối ngày', r => tien(r.noi_cuoi, true)], ['Vốn thay đổi', r => tien(r.ca_noi, true)], ['Giảm sâu nhất', r => tien(r.dd)], ['Nạp/rút', r => r.nap ? tien(r.nap, true) : '–'], ['Biên độ vàng', r => r.bien_do == null ? '–' : so(r.bien_do) + ' $'], ['Vàng đổi', r => r.vang == null ? '–' : dau(r.vang, 1) + ' $']], [...n].reverse()), true)
      + the('Đã chốt theo chiến lược từng ngày', dvt(), bang([['Ngày', r => ngay(r.ngay), '', r => r.ngay], ...cls.map(c => [ten(c), r => r.cl[c] == null ? '–' : T(r.cl[c])])], [...n].reverse()), true)
      + the('Thả nổi sâu nhất từng ngày', dvt(), bang([['Ngày', r => ngay(r.ngay), '', r => r.ngay], ...[...new Set(n.flatMap(r => Object.keys(r.noi)))].map(c => [ten(c), r => r.noi[c] == null ? '–' : tien(r.noi[c])])], [...n].reverse()), true));
    if (M) h += nhom('ptich', 'Theo tháng, thứ, chiều, mã', '', () => ctPhanTich());
    h += nhom('gio0', 'Theo giờ vào lệnh', '', () => { let h = ''; const gioMT = P.gio.map(g => [(g[0] + 24 - LECH_VN) % 24, g[1], g[2]]).sort((a, c) => a[0] - c[0]); h += the('Lãi/lỗ theo giờ vào lệnh', `${GHI_GIO}, ${dvt()}`, cot(gioMT.map(g => [g[0] + 'h', d2(g[2]), `${g[0]}h: ${tien(g[2], true)} ${dvt()}, ${g[1]} lệnh`]), { nua: 1, ten: 'Lãi lỗ theo giờ vào lệnh' }) + gap('gio', 'Xem bảng', bang([['Giờ', r => r[0] + 'h'], ['Lệnh', r => r[1]], ['Lãi/lỗ', r => T(r[2])]], gioMT))); return h; });
    h += chiTietHomNay();
    return h;
  },
  ea: veEA,
  nd() {
    return veTT() + (P.ttm?.ds?.length && ttChon !== 'vang' ? '' : veVang());
  }
};
/** Tính chất và hành vi từng chiến lược */
function ctTinhChat() {
  const c = P.chien_luoc; let h = '';
    h += the('Tính chất từng chiến lược', 'Ngược và thuận: giá của mã đó chạy bao nhiêu USD trong lúc giữ lệnh', bang([['Chiến lược', r => ten(r.chien_luoc)], ['Kiểu', r => KIEU[r.kieu] || E(r.kieu), 't'], ['Lệnh', r => r.so_lenh], ['Lãi/lỗ', r => T(r.tien)], ['% thắng', r => so(r.ti_le_thang)], ['PF', r => pf(r.pf)], ['TB thắng', r => tien(r.tb_thang)], ['TB thua', r => tien(r.tb_thua)], ['Lot TB', r => so(r.kl_tb, 2)], ['Lot max', r => so(r.kl_max, 2)], ['Chồng max', r => r.chong_max], ['Giữ', r => phut(r.giu_tb_phut), '', r => r.giu_tb_phut], ['% mua', r => so(r.mua_pct)], ['% chạm SL', r => so(r.sl_pct)], ['% chạm TP', r => so(r.tp_pct)], ['Ngược TB', r => so(r.mae_tb, 1)], ['Ngược P90', r => so(r.mae_p90, 1)], ['Thuận TB', r => so(r.mfe_tb, 1)], ['Ăn được % thuận', r => so(r.an_duoc_pct)], ['Thả nổi max/lệnh', r => tien(r.tha_noi_max)], ['Lệnh max / số dư', r => so(r.von_danh_nghia_max_pct) + '%']], c), true);
    for (const [n, v] of Object.entries(P.hanh_vi)) {
      const d = [...(v.xu_huong || []), ...(v.sau_thua || []), ...(v.phien || []).map(r => ({ ...r, nhom: 'Phiên ' + r.nhom }))];
      h += the('Hành vi: ' + ten(n), `Chuỗi thua dài nhất ${v.chuoi_thua_max ?? 0} lệnh${v.sl_quay_lai ? `; ${v.sl_quay_lai[0]}/${v.sl_quay_lai[1]} lần chạm SL rồi giá quay lại đúng hướng trong 4 giờ (SL trung bình ${so(v.sl_kc_tb, 1)} $)` : ''}`, bang([['Nhóm', r => E(r.nhom), 'w'], ['Lệnh', r => r.so_lenh], ['% thắng', r => so(r.ti_le_thang)], ['Lãi/lỗ', r => T(r.tien)]], d));
    }
  return h;
}

/* ---------- thống kê kiểu MagicStats ---------- */
let ky = 'all', xep = 'net', chonMg = null, lichT = null, lichN = null;
let an = new Set((kho('an') || '').split(',').filter(Boolean));   // magic đã ẩn, nhớ trên máy này
const hienMg = m => !an.has(String(m));
/** Dòng tổng của các EA đang hiện: cộng từ từng EA, Sharpe tính lại từ lịch ngày. Sụt giảm không cộng được nên để trống. */
function tongHien(B) {
  const d = B.filter(r => r.magic !== -1 && hienMg(r.magic)), c = k => d.reduce((s, r) => s + (r[k] || 0), 0), co = d.filter(r => r.n), von = P.ms.von;
  const g = { magic: -1, ten: 'Tổng', n: c('n'), thang: c('thang'), thua: c('thua'), net: c('net'), lai: c('lai'), lo: c('lo'), lot: c('lot'), mo: c('mo'), lot_mo: c('lot_mo'), noi: c('noi'), dd: null, ddn: null, ma: [...new Set(d.flatMap(r => r.ma.split(' ')))].join(' ') };
  if (!co.length) return g;
  g.dau = Math.min(...co.map(r => r.dau)); g.cuoi = Math.max(...co.map(r => r.cuoi)); g.lot_min = Math.min(...co.map(r => r.lot_min)); g.lot_max = Math.max(...co.map(r => r.lot_max));
  g.pf = g.lo > 0 ? g.lai / g.lo : g.lai > 0 ? 999 : 0; g.apr = g.net / von * 100 / (Math.max(g.cuoi - g.dau, 864e5) / (365.25 * 864e5));
  const r = []; for (let t = Math.floor(g.dau / 864e5) * 864e5; t <= g.cuoi; t += 864e5) { const v = Object.entries(P.ms.lich[t] || {}).reduce((s, [m, x]) => s + (hienMg(m) ? x[3] : 0), 0), w = new Date(t).getUTCDay(); if (v || (w && w < 6)) r.push(v / von); }
  const tb = r.reduce((s, x) => s + x, 0) / r.length, sd = Math.sqrt(r.reduce((s, x) => s + (x - tb) ** 2, 0) / (r.length - 1)); g.sharpe = r.length > 1 && sd > 0 ? tb / sd * Math.sqrt(252) : 0;
  return g;
}
const KY = { all: 'Từ đầu', thang: 'Tháng này', d30: '30 ngày', d7: '7 ngày', nay: 'Hôm nay' };
const XEP = { net: ['Lãi/lỗ', r => r.n ? r.net : r.noi], n: ['Số lệnh', r => r.n], thang: ['% thắng', r => r.n ? r.thang / r.n : null], pf: ['Profit factor', r => r.n ? r.pf : null], ddn: ['Sụt giảm', r => r.ddn], ls: ['Lãi / sụt', r => r.n && r.ddn ? r.net / r.ddn : null], sharpe: ['Sharpe', r => r.n ? r.sharpe : null], noi: ['Đang thả nổi', r => r.mo ? r.noi : null], lot: ['Tổng lot', r => r.n ? r.lot : null], ten: ['Tên EA', r => r.ten], magic: ['Magic', r => r.magic] };
let xepG = -1;
const nutLoc = (ds, chon, thuoc) => `<div class="loc">${Object.entries(ds).map(([k, v]) => `<button data-${thuoc}="${k}" aria-pressed="${k === String(chon)}">${v}</button>`).join('')}</div>`;
const pv = (x, k = 2) => x == null ? '–' : dau(x / P.ms.von * 100, k) + '%';
const mgTen = r => r.magic === -1 ? 'Tổng' : r.magic === 0 ? ten(r.ten) : ten(r.ten);
const tyLe = r => r.n ? so(r.thang / r.n * 100, 1) : '–';
/** Hai đường: đã chốt và equity thả nổi (có dải tới đáy) */
function duongDoi(d, nua, cao) {
  if (!d || d.length < 2) return '<p class="ghi">Chưa đủ số liệu để vẽ.</p>';
  const W = Math.max(330, nua && innerWidth > 820 ? rongMan() / 2 - 60 : rongMan() - 66), H = cao || (nua ? 190 : 260), L = 52, R = 14, tr = 12, day = 24, q = d.map(p => [p[0], d2(p[1]), d2(p[2]), d2(p[3])]);
  let a = Math.min(0, ...q.map(p => Math.min(p[1], p[2]))), b = Math.max(0, ...q.map(p => Math.max(p[1], p[3]))); if (a === b) b = 1; const le = (b - a) * .06; a -= le; b += le;
  const x0 = q[0][0], x1 = q[q.length - 1][0], X = t => L + (t - x0) / (x1 - x0 || 1) * (W - L - R), Y = v => tr + (b - v) / (b - a) * (H - tr - day);
  let s = '';
  for (const v of vach(a, b)) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v ? '--luoi' : '--truc'})"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${gon(v)}</text>`;
  const n = W < 500 ? 5 : 9, ng = x1 - x0 > 2 * 864e5, bx = [1, 2, 3, 6, 12, 24, 48, 72, 168, 336, 720, 1440, 2880].map(g => g * 36e5).find(g => (x1 - x0) / g <= n) || (x1 - x0) / n, l7 = 0;
  for (let t = Math.ceil((x0 + l7) / bx) * bx - l7; t <= x1; t += bx) s += `<text x="${Math.min(W - R - 14, Math.max(L + 14, X(t)))}" y="${H - 4}" text-anchor="middle">${ng ? ngay(t) : gio(t)}</text>`;
  const D = (i) => q.map(p => `${X(p[0]).toFixed(1)},${Y(p[i]).toFixed(1)}`);
  s += `<path d="M${D(3).join('L')}L${D(2).reverse().join('L')}Z" fill="var(--s2)" opacity=".25"/><path d="M${D(3).join('L')}" fill="none" stroke="var(--s2)" stroke-width="2" stroke-linejoin="round"/>`;
  s += `<path d="M${q.map((p, i) => (i ? 'H' + X(p[0]).toFixed(1) + 'V' + Y(p[1]).toFixed(1) : X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1))).join('')}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/>`;
  const k = usd ? 2 : 0, id = HINH.push({ kieu: 'd', d: q, X, Y, tr, H, day, W, o: { chu: p => `${ngayGio(p[0])}  chốt ${dau(p[1], k)}, thả nổi ${dau(p[3], k)}, đáy ${dau(p[2], k)}` } }) - 1;
  return `<div class="chu"><span><i style="background:var(--s1)"></i>Đã chốt</span><span><i style="background:var(--s2)"></i>Equity (gồm thả nổi, dải tới đáy)</span></div><svg viewBox="0 0 ${W} ${H}" data-h="${id}" role="img" aria-label="Đường đã chốt và equity">${s}<g class="tro"></g></svg>`;
}
function veLich() {
  const l = {}; for (const [t, o] of Object.entries(P.ms.lich)) { const q = Object.fromEntries(Object.entries(o).filter(e => hienMg(e[0]))); if (Object.keys(q).length) l[t] = q; }
  const ks = Object.keys(l).map(Number).sort((a, b) => a - b); if (!ks.length) return '<p class="ghi">Không có lệnh nào của các EA đang hiện.</p>';
  const thangCua = t => new Date(t).toISOString().slice(0, 7), dau_ = thangCua(ks[0]), cuoi = thangCua(ks[ks.length - 1]);
  if (!lichT || lichT > cuoi || lichT < dau_) lichT = cuoi;
  const [y, m] = lichT.split('-').map(Number), nd = new Date(Date.UTC(y, m, 0)).getUTCDate(), thu1 = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const gop = o => Object.values(o || {}).reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2], s[3] + v[3]], [0, 0, 0, 0]);
  const N = [...Array(nd)].map((_, i) => { const t = Date.UTC(y, m - 1, i + 1); return { t, d: i + 1, o: l[t], g: t === S.hn && !an.size && l[t] && S.tk ? [S.so_lenh, S.thang, gop(l[t])[2], S.chot] : gop(l[t]) }; }), max = Math.max(1, ...N.map(r => Math.abs(r.g[3])));
  const co = N.filter(r => r.o), tong = co.reduce((s, r) => s + r.g[3], 0), mt = P.ms.thang.find(r => r.nhom === lichT);
  const gonT = v => { const q = d2(v), a = Math.abs(q); return (v > 0 ? '+' : '') + (a >= 1000 ? so(q / 1000, 1) + 'K' : so(q, usd && a < 100 ? 1 : 0)); };
  let h = `<div class="lich"><div class="ldau"><button data-lich="-1" ${lichT <= dau_ ? 'disabled' : ''} aria-label="Tháng trước">‹</button><b>${hai(m)}/${y}</b><button data-lich="1" ${lichT >= cuoi ? 'disabled' : ''} aria-label="Tháng sau">›</button><span>${T(tong)} ${dvt()} (${pv(tong)})</span></div><p class="ghi">${co.reduce((s, r) => s + r.g[0], 0)} lệnh, ${co.filter(r => r.g[3] > 0).length} ngày lãi, ${co.filter(r => r.g[3] < 0).length} ngày lỗ${mt && !an.size ? `, sụt đã chốt sâu nhất ${tien(mt.dd)}` : ''}</p><div class="luoi">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN', 'Tuần'].map(x => `<span>${x}</span>`).join('')}`;
  for (let w = 0; w < Math.ceil((thu1 + nd) / 7); w++) {
    let wk = 0, c = 0;
    for (let i = 0; i < 7; i++) {
      const r = N[w * 7 + i - thu1]; if (!r) { h += '<div></div>'; continue; }
      if (!r.o) { h += `<div class="on"><small>${r.d}</small></div>`; continue; }
      wk += r.g[3]; c++; const v = r.g[3], dm = (15 + 45 * Math.abs(v) / max).toFixed(0);
      h += `<button class="on${lichN === r.t ? ' chon' : ''}" data-ngay="${r.t}" style="background:color-mix(in srgb,var(${v >= 0 ? '--duong' : '--am'}) ${dm}%,var(--mat))" aria-label="Ngày ${r.d}: ${tien(v, true)}, ${r.g[0]} lệnh"><small>${r.d}<em>${r.g[0]}</em></small><b>${gonT(v)}</b><small class="pt">${pv(v)}</small></button>`;
    }
    h += `<div class="on tuan">${c ? `<b class="${lop(wk)}">${gonT(wk)}</b><small class="pt">${pv(wk)}</small>` : ''}</div>`;
  }
  const o = {}; for (const r of N) if (r.o && (!lichN || r.t === lichN)) for (const [mg, v] of Object.entries(r.o)) { const q = o[mg] ||= [0, 0, 0, 0]; v.forEach((x, i) => q[i] += x); }
  const ds = Object.entries(o).map(([mg, v]) => ({ mg, v })).sort((a, b) => b.v[3] - a.v[3]); if (ds.length) ds.push({ mg: 'T', v: gop(o) });
  if (!lichN) return h + '</div><p class="ghi nap">Bấm một ngày để xem từng EA.</p></div>';
  return h + `</div><h3>${lichN ? `Ngày ${ngay(lichN)} theo EA <button data-ngay="${lichN}">Đóng</button>` : ''}</h3>` + bang([['EA', r => r.mg === 'T' ? '<b>Tổng</b>' : ten(P.ms.ten[r.mg])], ['Lệnh', r => r.v[0]], ['% thắng', r => so(r.v[1] / r.v[0] * 100)], ['Lot', r => so(r.v[2], 2)], ['Lãi/lỗ', r => T(r.v[3])], ['% vốn', r => pv(r.v[3])]], ds) + '</div>';
}
function veEA() {
  const M = P.ms; if (!M) return the('Thống kê', '', '<p>Đang chờ bản phân tích mới.</p>', true);
  const B = M.bang[ky] || [], coAn = B.some(r => r.magic !== -1 && !hienMg(r.magic)), g = coAn ? tongHien(B) : B.find(r => r.magic === -1) || { n: 0, net: 0 }, d = B.filter(r => r.magic !== -1 && hienMg(r.magic)).sort((a, b) => soSanh(XEP[xep][1](a), XEP[xep][1](b), xepG));
  const nh = (r, k) => r.n ? k(r) : '–'; let h = '';
  const dsAn = [...an].filter(m => M.ten[m]), khoiAn = dsAn.length ? `<div class="dan"><span class="ghi">Đã ẩn ${dsAn.length} EA, không tính vào tổng và lịch. Bấm để hiện lại:</span>${dsAn.map(m => `<button class="nho0" data-an="${m}">+ ${ten(M.ten[m])}</button>`).join('')}<button class="nho0" data-an="het">Hiện hết</button></div>` : '';
  const tay = d.filter(r => r.magic === 0), may = d.filter(r => r.magic !== 0), c = (q, k) => q.reduce((s, r) => s + (r[k] || 0), 0), co = d.filter(r => r.n), ch = d.filter(r => !r.n);
  const khoi = (nhan, q) => o1(nhan, T(c(q, 'net')), `${pv(c(q, 'net'))} vốn, ${so(c(q, 'n'))} lệnh, ${so(c(q, 'lot'), 2)} lot, PF ${c(q, 'lo') > 0 ? pf(c(q, 'lai') / c(q, 'lo')) : c(q, 'lai') > 0 ? '∞' : '–'}`);
  h += `<section class="the rong">${nutLoc(KY, ky, 'ky')}<div class="so ba">${khoi(TEN_TAY, tay)}${khoi('Các EA cộng lại', may)}${khoi('Tổng', d)}</div><p class="ghi nap">Lãi/lỗ đã chốt, ${dvt()}. ${TEN_TAY} là các lệnh vào tay, không có magic.</p></section>`;
  const hang = r => { const mo = chonMg === r.magic; return `<div class="ea"><button class="eah" data-mg="${r.magic}" aria-expanded="${mo}"><span><b>${mgTen(r)}</b><small>${r.n ? `${so(r.n)} lệnh${r.n < 30 ? ' (còn ít)' : ''}, thắng ${so(r.thang / r.n * 100)}%, PF ${pf(r.pf)}` : `${r.mo} lệnh đang mở`}${r.n && r.mo ? `, thả nổi ${tien(r.noi, true)}` : ''}</small></span>${duongNho(r.magic)}<b>${T(r.n ? r.net : r.noi)}</b></button>${mo ? chiTietEA(r) : ''}</div>`; };
  h += the('Xếp hạng', 'Đường nhỏ là đường vốn từ đầu, gồm thả nổi, mỗi EA một thang riêng. Bấm một dòng để xem lớn.', `<div class="sx luon"><label>Xếp theo <select id="chonxep">${Object.entries(XEP).map(([k, v]) => `<option value="${k}"${k === xep ? ' selected' : ''}>${v[0]}</option>`).join('')}</select></label>${nutChieu('data-chieu="1"', xepG)}</div>` + khoiAn + (co.map(hang).join('') || '<p>Không có EA nào đóng lệnh trong kỳ này.</p>') + (ch.length ? `<h3>Chưa đóng lệnh nào, đang thả nổi</h3>` + ch.map(hang).join('') : ''), true);
  h += nhom('ms', 'Bảng đầy đủ kiểu MagicStats', `${d.length} EA, 18 cột`, () => { let h = '';
  h += `<section class="the rong"><p class="ghi">Cùng cách tính với EA MagicStats. % trên vốn ${tien(M.von)} ${dvt()}. Cập nhật ${gioVN(P.luc)}, 5 phút một lần.</p><div class="so">${o1('Lãi/lỗ', T(g.net), pv(g.net) + ' vốn')}${o1('Số lệnh', so(g.n), g.n ? `Thắng ${tyLe(g)}%, ${g.thua} lệnh thua` : '')}${o1('Profit factor', g.n ? pf(g.pf) : '–', g.n ? `Lãi ${tien(g.lai)} / lỗ ${tien(g.lo)}` : '')}${o1('Sharpe', g.n ? so(g.sharpe, 2) : '–', 'Theo ngày, quy năm')}${o1('Sụt đã chốt', g.dd == null ? '–' : so(g.dd / M.von * 100, 2) + '%', g.dd == null ? 'Hiện hết EA để xem' : tien(g.dd))}${o1('Sụt gồm thả nổi', g.ddn == null ? '–' : so(g.ddn / M.von * 100, 2) + '%', (g.ddn == null ? 'Hiện hết EA để xem' : tien(g.ddn)) + (g.ddn_luc ? ', ' + ngayGio(g.ddn_luc) : ''))}${o1('Lãi / sụt sâu nhất', g.ddn ? so(g.net / g.ddn, 2) : '–', 'Càng cao càng tốt')}${o1('APR', g.n ? so(g.apr, 1) + '%' : '–', g.n && (g.cuoi - g.dau) < 60 * 864e5 ? 'Quá ngắn, chưa đáng tin' : '')}${o1('Tổng lot', so(g.lot || 0, 2))}${o1('Đang thả nổi', T(g.noi || 0), `${g.mo || 0} lệnh, ${so(g.lot_mo || 0, 2)} lot`)}</div></section>`;
  const cot_ = [['EA', r => r.magic === -1 ? '<b>Tổng</b>' : mgTen(r)], ['Lệnh', r => r.n], ['% thắng', tyLe], ['Lãi/lỗ', r => T(r.net)], ['% vốn', r => pv(r.net)], ['APR', r => nh(r, x => so(x.apr, 1) + '%')], ['Sụt chốt', r => tien(r.dd)], ['Sụt chốt %', r => r.dd == null ? '–' : so(r.dd / M.von * 100, 2) + '%'], ['Sụt thả nổi', r => tien(r.ddn)], ['Sụt thả nổi %', r => r.ddn == null ? '–' : so(r.ddn / M.von * 100, 2) + '%'], ['PF', r => nh(r, x => pf(x.pf))], ['Sharpe', r => nh(r, x => so(x.sharpe, 2))], ['Tổng lot', r => nh(r, x => so(x.lot, 2))], ['Lot TB', r => nh(r, x => so(x.lot / x.n, 2))], ['Lot min', r => nh(r, x => so(x.lot_min, 2))], ['Lot max', r => nh(r, x => so(x.lot_max, 2))], ['Đang mở', r => r.mo ? T(r.noi) : '–'], ['Mã', r => E(r.ma) || '–', 't'], ['Ẩn', r => r.magic === -1 ? '–' : `<button class="nho0" data-an="${r.magic}" aria-label="Ẩn ${mgTen(r)}">Ẩn</button>`, 't']];
  h += the('Từng EA', '', bang(cot_, [...d, g]), true);
  return h; });
  h += nhom('tc', 'Tính chất và hành vi', 'Lot, chồng lệnh, giá chạy ngược', ctTinhChat);
  return h;
}
/** Mọi đường vốn trên một biểu đồ, chỉ tính đã chốt, cùng một thang. Chọn nhiều tên thì chỉ vẽ các đường đó; chọn đúng một tên thì vẽ thêm thả nổi */
let ecChon = new Set();
/** Đường bậc thang: số đã chốt chỉ đổi lúc đóng lệnh */
const bac = (d, X, Y) => d.map((p, i) => i ? 'H' + X(p[0]).toFixed(1) + 'V' + Y(p[1]).toFixed(1) : X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('');
function dsEC() {
  const M = P.ms, mau = Object.fromEntries(Object.keys(M.ten).map(Number).filter(m => m > 0).sort((a, b) => a - b).map((m, i) => [m, `oklch(.63 .16 ${(i * 137.5 + 20) % 360 | 0})`])), anEA = [...an].some(m => m !== '0' && M.ten[m]), cuoi = m => M.duong[m][M.duong[m].length - 1][1];
  const ea = M.bang.all.filter(r => r.magic > 0 && hienMg(r.magic) && M.duong[r.magic]?.length > 1).map(r => ({ m: r.magic, ten: mgTen(r), mau: mau[r.magic], v: cuoi(r.magic) })).sort((a, b) => b.v - a.v);
  const chung = [[-1, 'Toàn tài khoản', 'var(--chu)', !an.size], [-2, 'Các EA cộng lại', 'var(--s2)', !anEA], [0, TEN_TAY, 'var(--s1)', hienMg(0)]].filter(c => c[3] && M.duong[c[0]]?.length > 1).map(c => ({ m: c[0], ten: c[1], mau: c[2], v: cuoi(c[0]), to: true }));
  return [...chung, ...ea];
}
function veEC() {
  const ds = dsEC(); if (!ds.length) return '';
  const co = ds.filter(c => ecChon.has(c.m)), ve_ = co.length ? co : ds, chiEA = co.length && co.length === ds.filter(c => c.m > 0).length && co.every(c => c.m > 0);
  const W = Math.max(330, rongMan() - 66), H = innerWidth > 820 ? 400 : 320, L = 52, R = 14, tr = 12, day = 24;
  const q = ve_.map(c => ({ ...c, d: duongEA(c.m).map(p => [p[0], d2(p[1])]) })).filter(c => c.d.length > 1);
  if (!q.length) return the('EC', '', '<p>Chưa đủ số liệu để vẽ.</p>', true);
  const vs = q.flatMap(c => c.d.map(p => p[1])); let a = Math.min(0, ...vs), b = Math.max(0, ...vs); if (a === b) b = 1; const le = (b - a) * .05; a -= le; b += le;
  const x0 = Math.min(...q.map(c => c.d[0][0])), x1 = Math.max(...q.map(c => c.d[c.d.length - 1][0])), X = t => L + (t - x0) / (x1 - x0 || 1) * (W - L - R), Y = v => tr + (b - v) / (b - a) * (H - tr - day);
  let s = '';
  for (const v of vach(a, b, 6)) s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v ? '--luoi' : '--truc'})"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${gon(v)}</text>`;
  const n = W < 500 ? 5 : 9, bx = [1, 2, 3, 6, 12, 24, 48, 72, 168, 336, 720, 1440, 2880].map(g => g * 36e5).find(g => (x1 - x0) / g <= n) || (x1 - x0) / n;
  for (let t = Math.ceil(x0 / bx) * bx; t <= x1; t += bx) s += `<text x="${Math.min(W - R - 14, Math.max(L + 14, X(t)))}" y="${H - 4}" text-anchor="middle">${x1 - x0 > 2 * NG ? ngay(t) : gio(t)}</text>`;
  for (const c of [...q].reverse()) s += `<path d="M${bac(c.d, X, Y)}" fill="none" style="stroke:${c.mau}" stroke-width="${c.to ? 3 : co.length ? 2 : 1.5}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const nut = `<div class="loc"><button data-ec="het" aria-pressed="${!co.length}">Tất cả</button><button data-ec="ea" aria-pressed="${!!chiEA}">Chỉ các EA</button></div>`;
  let ghi, hinh;
  if (co.length === 1) {
    const c = co[0], e = P.ms.duong[c.m], [, chot, , noi] = e[e.length - 1], r = P.ms.bang.all.find(z => z.magic === c.m);
    ghi = `<b>${c.ten}</b>, từ đầu, ${dvt()}: chốt ${tien(chot, true)} (${pv(chot)} vốn ban đầu${r?.n && r.apr != null ? `, APR ${dau(r.apr, 1)}%` : ''}), thả nổi ${tien(noi - chot, true)}${r?.ddn == null ? '' : `, sụt sâu nhất ${tien(r.ddn)}`}. Bấm lại tên để về bảng chung.`;
    hinh = duongDoi(duongEA(c.m), false, H - 26);
  } else {
    const id = HINH.push({ kieu: 'n', ds: q, X, Y, tr, H, day, W }) - 1;
    ghi = `Lãi/lỗ đã chốt từ đầu, ${dvt()}, không tính thả nổi. Bấm một tên để xem riêng, có cả thả nổi; bấm thêm tên khác để so sánh.`;
    hinh = `<svg viewBox="0 0 ${W} ${H}" data-h="${id}" role="img" aria-label="Lãi lỗ đã chốt của toàn tài khoản, ${TEN_TAY} và từng EA">${s}<g class="tro"></g></svg>`;
  }
  return the('EC', ghi, nut + hinh + `<div class="ecds">${ds.map(c => `<button data-ec="${c.m}" aria-pressed="${ecChon.has(c.m)}"${co.length && !ecChon.has(c.m) ? ' class="mo_"' : ''}><i style="background:${c.mau}"></i><span>${c.ten}</span><b>${T(c.v)}<small>${pv(c.v)}</small></b></button>`).join('')}</div>${an.size ? '<p class="ghi nap">Đang ẩn một số EA nên không có đường cộng chung. Vào tab EA, bấm “Hiện hết” để xem lại.</p>' : ''}`, true);
}
/** Trỏ trên biểu đồ nhiều đường: lấy đường gần ngón tay nhất */
function troEC(e, v, h, x, y) {
  let g = null;
  for (const c of h.ds) { const p = c.d.reduce((a, p) => Math.abs(h.X(p[0]) - x) < Math.abs(h.X(a[0]) - x) ? p : a), k = Math.abs(h.X(p[0]) - x) * 3 + Math.abs(h.Y(p[1]) - y); if (!g || k < g.k) g = { c, p, k }; }
  const { c, p } = g; troCu = v.querySelector('.tro');
  troCu.innerHTML = `<path d="M${bac(c.d, h.X, h.Y)}" fill="none" style="stroke:${c.mau}" stroke-width="4" stroke-linejoin="round"/><line x1="${h.X(p[0])}" x2="${h.X(p[0])}" y1="${h.tr}" y2="${h.H - h.day}" stroke="var(--truc)"/><circle cx="${h.X(p[0])}" cy="${h.Y(p[1])}" r="5" style="fill:${c.mau}" stroke="var(--mat)" stroke-width="2"/>`;
  const o = document.createElement('i'); o.innerHTML = c.ten; hienTip(e, `${o.textContent}  ${dau(p[1], usd ? 2 : 0)} ${dvt()}, ${ngayGio(p[0])}`);
}
/** Đường vốn của một EA, bỏ đoạn đầu khi EA chưa có lệnh nào */
function duongEA(mg) { const d = P.ms.duong[mg] || [], i = d.findIndex(p => p[1] || p[2] || p[3]); return i < 0 ? [] : d.slice(Math.max(0, i - 1)); }
/** Đường vốn thu nhỏ (gồm thả nổi), mỗi EA một thang riêng, nét đứt là mốc 0 */
function duongNho(mg) {
  const d = duongEA(mg); if (d.length < 2) return '<i class="ec"></i>';
  const v = d.map(p => p[3]), a = Math.min(0, ...v), b = Math.max(0, ...v), x0 = d[0][0], x1 = d[d.length - 1][0], X = t => 1 + (t - x0) / (x1 - x0 || 1) * 86, Y = q => 2 + (b - q) / (b - a || 1) * 30;
  return `<svg class="ec" viewBox="0 0 88 34" aria-hidden="true"><line x1="0" x2="88" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--truc)" stroke-dasharray="2 3"/><path d="M${d.map(p => X(p[0]).toFixed(1) + ',' + Y(p[3]).toFixed(1)).join('L')}" fill="none" stroke="var(${v[v.length - 1] >= 0 ? '--duong' : '--am'})" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}
function chiTietEA(r) {
  const V = P.ms.von, a = P.ms.bang.all.find(q => q.magic === r.magic) || r;
  return `<div class="eact"><div class="so">${r.n ? o1('Lot TB / lớn nhất', `${so(r.lot / r.n, 2)} / ${so(r.lot_max, 2)}`) : ''}${o1('Sụt gồm thả nổi', tien(r.ddn), so(r.ddn / V * 100, 2) + '% vốn')}${r.n && r.ddn ? o1('Lãi / sụt', so(r.net / r.ddn, 2), 'Càng cao càng tốt') : ''}${o1('Đang mở', r.mo ? T(r.noi) : '–', r.mo ? `${r.mo} lệnh, ${so(r.lot_mo, 2)} lot` : '')}</div><p class="ghi nap">Đường vốn từ lệnh đầu tiên, ${dvt()}</p>${duongDoi(duongEA(a.magic))}<button class="nho0" data-an="${r.magic}">Ẩn EA này khỏi tổng</button></div>`;
}
function ctPhanTich() {
  const M = P.ms; let h = '';
  const a = M.bang.all.find(r => r.magic === -1), THU = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'], cs = [['Lệnh', r => r.n], ['% thắng', tyLe], ['PF', r => pf(r.pf)], ['Lãi/lỗ', r => T(r.net)]], nl = P.ngay.filter(r => r.so_lenh);
  h += the('Phân tích từ đầu', `Toàn bộ ${so(a.n)} lệnh, gồm cả EA đã ẩn, ${ngay(a.dau)}–${ngay(a.cuoi)}`, `<div class="so">${o1('Lãi TB mỗi lệnh', T(a.net / a.n))}${o1('Lãi TB mỗi ngày', T(a.net / nl.length), `${nl.length} ngày có lệnh`)}${o1('Thắng TB / thua TB', `${tien(a.lai / a.thang)} / ${tien(-a.lo / a.thua)}`)}${o1('Chuỗi thắng dài nhất', M.chuoi_thang[0] + ' lệnh', tien(M.chuoi_thang[1], true))}${o1('Chuỗi thua dài nhất', M.chuoi_thua[0] + ' lệnh', tien(M.chuoi_thua[1], true))}${o1('Lâu nhất chưa lập đỉnh mới', so(a.dd_dai, 1) + ' ngày')}</div>`, true);
  h += the('Từng tháng', '', bang([['Tháng', r => r.nhom.slice(5) + '/' + r.nhom.slice(0, 4), '', r => r.nhom], ...cs, ['% vốn', r => pv(r.net)], ['Sụt chốt', r => tien(r.dd)]], [...M.thang].reverse()));
  h += the('Theo thứ', 'Theo ngày đóng lệnh', bang([['Thứ', r => THU[r.nhom], '', r => r.nhom], ...cs], M.thu));
  h += the('Mua và bán', '', bang([['Chiều', r => E(r.nhom)], ...cs], M.chieu));
  h += the('Theo mã', '', bang([['Mã', r => E(r.nhom)], ...cs], M.ma));
  return h;
}

/* ---------- vẽ + trạng thái ---------- */
function ve() {
  if (!S) return;
  anTip(); HINH.length = 0; soBang = 0; KB.length = 0;
  const cuon = [...document.querySelectorAll('.cuon')].map(e => e.scrollLeft);
  $('#tab').innerHTML = Object.entries(TAB).map(([k, v]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${v}</button>`).join(''); $('#app').dataset.tab = tab;
  $('#dv').textContent = dvt();
  if (tab === 'tt' ? !S.tk : !P) $('#ruot').innerHTML = `<section class="the rong"><p>${tab !== 'tt' ? 'Đang chờ bản phân tích đầu tiên (khoảng 1 phút).' : 'Chưa có số liệu trực tiếp. Mở MT5 trên máy tính rồi chờ khoảng 1 phút.'}</p></section>`;
  else $('#ruot').innerHTML = VE[tab]();
  document.querySelectorAll('.cuon').forEach((e, i) => { if (cuon[i]) e.scrollLeft = cuon[i]; });
  trangThai();
}
function trangThai() {
  if (!S) return;
  const tre = Math.max(0, (Date.now() - S.t) / 1000), i = $('#cham'), c = $('#canh');
  const lau = tre < 90 ? `${Math.round(tre)} giây trước` : tre < 5400 ? `${Math.round(tre / 60)} phút trước` : `lúc ${gioVN(S.t)}`;
  let m = '', k = 'ok';
  if (tre > 420) { k = 'loi'; m = `Số liệu dừng từ ${gioVN(S.t)}. Máy tính đang tắt, ngủ, mất mạng, hoặc bộ đẩy đã dừng.`; }
  else if (S.tt === 'mt5_tat') { k = 'loi'; m = 'MT5 trên máy tính đang tắt.' + (S.t_so ? ` Đang hiện số liệu lúc ${gioVN(S.t_so)}.` : ''); }
  else if (S.tt === 'sai_tk') { k = 'loi'; m = 'MT5 đang đăng nhập tài khoản khác nên không lấy số liệu.'; }
  else if (S.tt === 'mat_ket_noi') { k = 'cham'; m = 'MT5 đang mất kết nối máy chủ, số liệu có thể cũ.'; }
  else if (S.du_ls === false) { k = 'cham'; m = 'MT5 chưa tải đủ lịch sử lệnh, số đã chốt có thể thiếu.'; }
  else if (loiMang > 2) { k = 'cham'; m = 'Không tải được số liệu mới từ GitHub, đang thử lại.'; }
  i.className = k; $('#ttchu').textContent = S.t_so ? 'Số liệu lúc ' + gioVN(S.t_so) : 'Cập nhật ' + lau; c.hidden = !m; c.textContent = m;
  $('#mini').innerHTML = S.tk ? T(S.chot) + ' ' + dvt() : ''; document.title = S.tk && tre <= 420 && !S.t_so ? `${tien(S.chot, true)} ${dvt()} · PnL` : 'Theo dõi PnL';
}
async function tai() {
  if (dangTai || !khoa) return; dangTai = true;
  try {
    const m = await giai(await taiGoi('l'), 'l', khoa); let moi = !S || m.t > S.t;
    if (moi) { S = m; }
    if (S.vp && S.vp !== vp) { const q = await giai(await taiGoi('p'), 'p', khoa); if (!P || q.luc >= P.luc) { P = q; MAGIC = Object.fromEntries(Object.entries(P.ms?.ten || {}).filter(e => e[0] !== '0').map(e => [e[1], e[0]])); } vp = S.vp; moi = true; }
    loiMang = 0;
    const chon = getSelection && String(getSelection()); if (moi && !chon && !(document.activeElement?.matches('select,#ruot input') && Date.now() - luChon < 6e4)) ve();
  } catch (e) {
    loiMang++; console.warn(e);
    if (e.name === 'OperationError' && !S) { dangTai = false; return thoat('Mật khẩu đã đổi, nhập lại.'); }
  }
  dangTai = false; trangThai();
}
function vao() { $('#khoa').hidden = true; $('#app').hidden = false; tai(); }
async function thoat(chu = '') { khoa = S = P = vp = null; try { await db(s => s.delete('khoa')); } catch { } $('#app').hidden = true; $('#ruot').innerHTML = ''; $('#khoa').hidden = false; $('#loi').textContent = chu; $('#mk').focus(); }

$('#khoa').addEventListener('submit', async e => {
  e.preventDefault(); const nut = $('#mo'); nut.disabled = true; $('#loi').textContent = 'Đang mở…';
  try {
    const b = await taiGoi('l'), k = await tao($('#mk').value.trim(), b.slice(4, 20));
    try { await giai(b, 'l', k); } catch { throw new Error('Sai mật khẩu.'); }
    khoa = k; $('#mk').value = ''; $('#loi').textContent = '';
    if ($('#nho').checked) try { await db(s => s.put(k, 'khoa')); } catch { }
    vao();
  } catch (x) { $('#loi').textContent = x.message === 'Sai mật khẩu.' ? x.message : 'Không tải được số liệu (' + x.message + '). Thử lại sau ít phút.'; }
  nut.disabled = false;
});
$('#tab').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; scrollTo(0, 0); ve(); } });
$('#ruot').addEventListener('click', e => { const b = e.target.closest('[data-loc]'); if (b) { locCL = b.dataset.loc; ve(); } const m = e.target.closest('[data-them]'); if (m) { moRong.add(m.dataset.them); ve(); } });
$('#ruot').addEventListener('toggle', e => { const g = e.target.dataset?.g; if (g) { e.target.open ? moRong.add(g) : moRong.delete(g); if (e.target.open && e.target.dataset.luoi && !e.target.querySelector('.ruotnhom').innerHTML) ve(); } }, true);
$('#ruot').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const s = b.dataset;
  if (s.an) { s.an === 'het' ? an.clear() : an.has(s.an) ? an.delete(s.an) : an.add(s.an); kho('an', [...an].join(',')); } else if (s.tt) ttChon = s.tt; else if (s.tin != null) tinChon = s.tin; else if (s.ec) { const m = +s.ec; s.ec === 'het' ? ecChon.clear() : s.ec === 'ea' ? ecChon = new Set(dsEC().filter(c => c.m > 0).map(c => c.m)) : ecChon.has(m) ? ecChon.delete(m) : ecChon.add(m); } else if (s.ky) ky = s.ky; else if (s.chieu) xepG = -xepG; else if (s.sap) { const [k, i] = s.sap.split('.').map(Number), b = KB[k], c = SAP[b.khoa]; SAP[b.khoa] = { i, g: c?.i === i ? -c.g : chieuDau(b, i) }; } else if (s.kydo) { kyDo = s.kydo; moRong.delete('chonngay'); } else if (s.monc) { moRong.has('chonngay') ? moRong.delete('chonngay') : moRong.add('chonngay'); }
  else if (s.xemky) { const v = ['#tungay', '#denngay'].map(q => $(q)).map(q => Math.min(Math.max(Date.parse(q.value) || +Date.parse(q.min), Date.parse(q.min)), Date.parse(q.max))); chonNgay = v.sort((a, b) => a - b); ngayTam = null; kyDo = 'chon'; moRong.delete('chonngay'); } else if (s.mg) chonMg = chonMg === +s.mg ? null : +s.mg; else if (s.ngay) lichN = lichN === +s.ngay ? null : +s.ngay;
  else if (s.lich) { const [y, m] = lichT.split('-').map(Number); lichT = new Date(Date.UTC(y, m - 1 + +s.lich, 1)).toISOString().slice(0, 7); lichN = null; } else return;
  ve();
});
$('#ruot').addEventListener('input', e => { if (e.target.type === 'date') { const v = ['#tungay', '#denngay'].map(q => Date.parse($(q).value)); if (v.every(Boolean)) ngayTam = v; } });
let luChon = 0;   // đang mở danh sách chọn thì tạm chưa vẽ lại, kẻo danh sách tự đóng
$('#ruot').addEventListener('focusin', e => { if (e.target.matches('select,input')) luChon = Date.now(); });
$('#ruot').addEventListener('change', e => {
  const s = e.target; if (s.tagName !== 'SELECT') return;
  if (s.id === 'chonxep') { xep = s.value; xepG = xep === 'ten' || xep === 'magic' ? 1 : -1; }
  else { const b = KB[s.dataset.sapchon]; if (s.value === '') delete SAP[b.khoa]; else SAP[b.khoa] = { i: +s.value, g: chieuDau(b, +s.value) }; }
  luChon = 0; ve();
});
$('#dv').onclick = () => { usd = !usd; kho('dv', usd ? 'USD' : 'USC'); ve(); };
$('#ra').onclick = () => thoat();
const datNen = n => { n ? document.documentElement.dataset.nen = n : delete document.documentElement.dataset.nen; };
$('#nen').onclick = () => { const toi = kho('nen') ? kho('nen') === 'toi' : matchMedia('(prefers-color-scheme:dark)').matches; const n = toi ? 'sang' : 'toi'; kho('nen', n); datNen(n); };
datNen(kho('nen'));
const cuonTrang = () => $('#app').classList.toggle('xuong', scrollY > 150); addEventListener('scroll', cuonTrang, { passive: true });
setInterval(trangThai, 1000);
setInterval(() => { if (!document.hidden) tai(); }, DOC_MOI * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tai(); });
let cho; let rongCu = innerWidth; addEventListener('resize', () => { if (innerWidth === rongCu) return; rongCu = innerWidth; clearTimeout(cho); cho = setTimeout(ve, 200); });
(async () => { try { khoa = await db(s => s.get('khoa')); } catch { } khoa ? vao() : ($('#khoa').hidden = false, $('#mk').focus()); })();
