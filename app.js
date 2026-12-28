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
  return new Response(new Blob([ro]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

/* ---------- định dạng ---------- */
const so = (x, k = 0) => x == null ? '–' : Number(x).toLocaleString('vi-VN', { minimumFractionDigits: k, maximumFractionDigits: k }).replace('-', '−');
const dau = (x, k = 0) => x == null ? '–' : (x > 0 ? '+' : '') + so(x, k);
const tien = (x, d = false) => { if (x == null) return '–'; const v = usd ? x / 100 : x, k = usd ? 2 : 0; return d ? dau(v, k) : so(v, k); };
const dvt = () => usd ? 'USD' : 'USC';
const lop = x => x > 0 ? 'd' : x < 0 ? 'a' : '';
const T = (x) => `<span class="${lop(x)}">${tien(x, true)}</span>`;
const vn = t => new Date(t + 7 * 36e5);
const hai = n => String(n).padStart(2, '0');
const gio = t => { const d = vn(t); return `${hai(d.getUTCHours())}:${hai(d.getUTCMinutes())}`; };
const ngay = t => { const d = new Date(t); return `${hai(d.getUTCDate())}/${hai(d.getUTCMonth() + 1)}`; };  // mốc ngày máy chủ (UTC)
const ngayGio = t => { const d = vn(t); return `${hai(d.getUTCDate())}/${hai(d.getUTCMonth() + 1)} ${gio(t)}`; };
const pf = x => x == null ? '–' : x >= 999 ? '∞' : so(x, 2);
const phut = m => m == null ? '–' : m < 120 ? so(m) + ' ph' : so(m / 60, 1) + ' giờ';
const gon = v => { const a = Math.abs(v); return a >= 1e4 ? so(v / 1e3, a % 1000 ? 1 : 0) + 'K' : so(v, a < 10 && v % 1 ? 1 : 0); };
const ten = s => E(String(s).replace(/ \((GOLD PRO EA clone|bán theo phân kỳ|comment \{số\}|các phần)\)/, ''));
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
  const n = W < 500 ? 5 : 9, bx = [.25, .5, 1, 2, 3, 4, 6, 12, 24, 48, 72, 168, 336, 720, 1440, 2880].map(g => g * 36e5).find(g => (x1 - x0) / g <= n) || (x1 - x0) / n, le7 = bx >= 864e5 ? 0 : 7 * 36e5;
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
  const W = Math.max(330, innerWidth > 820 ? rongMan() / 2 - 60 : rongMan() - 66), h = 34, L = Math.min(170, W * .38), le = 74;
  const a = Math.min(0, ...d.map(p => p[1])), b = Math.max(0, ...d.map(p => p[1])), k0 = L + (a < 0 ? le : 4), k1 = W - (b > 0 ? le : 4), X = v => k0 + (v - a) / (b - a || 1) * (k1 - k0), z = X(0);
  let s = '';
  d.forEach((p, i) => {
    const y = i * h + 8, x = X(p[1]), w = Math.abs(x - z), r = Math.min(4, w), k = p[1] >= 0 ? 1 : -1, nh = p[0].length > L / 7 ? p[0].slice(0, L / 7 | 0) + '…' : p[0];
    s += `<text x="0" y="${y + 13}">${E(nh)}</text>`;
    if (w > .3) s += `<path d="M${z},${y}H${x - k * r}Q${x},${y} ${x},${y + r}V${y + 18 - r}Q${x},${y + 18} ${x - k * r},${y + 18}H${z}Z" fill="var(${k > 0 ? '--duong' : '--am'})"/>`;
    s += `<text class="dam" x="${x + k * 6}" y="${y + 13}" text-anchor="${k > 0 ? 'start' : 'end'}">${dau(p[1], usd ? 2 : 0)}</text><rect x="0" y="${y - 6}" width="${W}" height="${h}" fill="transparent" data-t="${E(p[2] || p[0])}"/>`;
  });
  return `<svg viewBox="0 0 ${W} ${d.length * h}" role="img" aria-label="Lãi lỗ theo chiến lược">${s}<line x1="${z}" x2="${z}" y1="0" y2="${d.length * h}" stroke="var(--truc)"/></svg>`;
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
  const r = v.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * h.W; let lo = 0, hi = h.d.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; h.X(h.d[m][0]) < x ? lo = m : hi = m; }
  const p = Math.abs(h.X(h.d[lo][0]) - x) < Math.abs(h.X(h.d[hi][0]) - x) ? h.d[lo] : h.d[hi];
  troCu = v.querySelector('.tro');
  troCu.innerHTML = `<line x1="${h.X(p[0])}" x2="${h.X(p[0])}" y1="${h.tr}" y2="${h.H - h.day}" stroke="var(--truc)"/><circle cx="${h.X(p[0])}" cy="${h.Y(p[1])}" r="4.5" fill="var(--s1)" stroke="var(--mat)" stroke-width="2"/>`;
  hienTip(e, `${ngayGio(p[0])}  ${h.o.so ? h.o.so(p[1]) : dau(p[1]) + ' ' + dvt()}`);
}

/* ---------- mảnh giao diện ---------- */
const the = (tieu, ghi, ruot, rong) => `<section class="the${rong ? ' rong' : ''}"><h2>${tieu}</h2>${ghi ? `<p class="ghi">${ghi}</p>` : ''}${ruot}</section>`;
const o1 = (nhan, so_, phu = '') => `<div><span>${nhan}</span><b>${so_}</b>${phu ? `<span>${phu}</span>` : ''}</div>`;
let soBang = 0;
const DAU_THE = new Set(['Lãi/lỗ', 'PnL', 'Đã chốt']);   // cột đưa lên góc phải của thẻ trên điện thoại
const bang = (cot, d) => { const the = cot.length > 5, id = tab + soBang++, chinh = the ? cot.findIndex(c => DAU_THE.has(c[0])) : -1;
  return d.length ? `<div class="cuon${the ? ' tb' : ''}${the && d.length > 8 && !moRong.has(id) ? ' it' : ''}"><table><thead><tr>${cot.map(c => `<th class="${c[2] || ''}">${c[0]}</th>`).join('')}</tr></thead><tbody>${d.map(r => `<tr>${cot.map((c, i) => { const v = c[1](r); return `<td class="${c[2] || ''}${i === chinh ? ' pl' : ''}${v === '–' ? ' rong0' : ''}" data-n="${c[0]}">${v}</td>`; }).join('')}</tr>`).join('')}</tbody></table>${the && d.length > 8 && !moRong.has(id) ? `<button class="them" data-them="${id}">Xem cả ${d.length} dòng</button>` : ''}</div>` : '<p class="ghi">Không có.</p>'; };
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
const TAB = { tt: 'Trực tiếp', cl: 'Chiến lược', ls: 'Lịch sử', nd: 'Nhận định', lk: 'Lời khuyên' };
const VE = {
  tt() {
    const k = S.tk, x = tinh(), g = S.gia, md = P?.cai_dat.maxdd_muc_tieu_pct || 20; let h = '';
    const cl = Object.entries(S.cl).map(([t, c]) => ({ t, ...c, tong: c.chot + c.noi })).sort((a, b) => b.tong - a.tong);
    h += `<section class="the rong"><div class="dau"><div><span class="ghi">PnL hôm nay, gồm lệnh đang mở (${dvt()})</span><div class="hero ${lop(x.homNay)}">${tien(x.homNay, true)}</div><span class="ghi">${x.homNay == null ? 'Đang chờ phân tích đầu ngày' : dau(x.homNay / x.soDuDau * 100, 2) + '% số dư đầu ngày'}${usd ? '' : ' · ' + (x.homNay == null ? '' : dau(x.homNay / 100, 2) + ' USD')}</span></div></div>
    <div class="so" style="margin-top:16px">${o1('Đã chốt hôm nay', T(S.chot), `${S.so_lenh} lệnh, thắng ${S.so_lenh ? so(S.thang / S.so_lenh * 100) : 0}%`)}${o1('Đang thả nổi', T(x.noi), `${S.mo.length} lệnh mở${S.cho ? `, ${S.cho} lệnh chờ` : ''}`)}${P && P.hom_nay === S.hn && P.noi_dau_ngay != null ? o1('Thả nổi đầu ngày', T(P.noi_dau_ngay), 'Đã tính vào ngày trước') : ''}${o1('Vốn', tien(k.von), 'Số dư ' + tien(k.so_du))}${o1('Tổng lãi/lỗ từ đầu', T(x.pnl), 'Đã nạp ròng ' + tien(k.nap))}${o1('Sụt từ đỉnh', x.sut == null ? '–' : so(x.sut, 1) + '%', P ? `Sâu nhất ${so(P.tong.sut_max_pct, 1)}%, giới hạn ${so(md)}%` : '')}${o1('Mức ký quỹ', k.ky_quy ? so(k.muc_kq) + '%' : '–', 'Ký quỹ đang giữ ' + tien(k.ky_quy))}${g ? o1('Giá ' + E(g.ma), so(g.bid, 2), g.dong_truoc ? `${dau(g.bid - g.dong_truoc, 1)} $ so với hôm trước` : '') : ''}${S.nap_hn ? o1('Nạp/rút hôm nay', tien(S.nap_hn, true), 'Không tính vào PnL') : ''}</div></section>`;
    h += the('Đường PnL hôm nay', `${dvt()}, bỏ nạp/rút, tính từ 07:00`, duong(x.duong, { nhanX: gio, ten: 'PnL hôm nay theo phút', so: v => dau(v, usd ? 2 : 0) + ' ' + dvt() }), true);
    h += the('Theo chiến lược hôm nay', `Lãi/lỗ cả lệnh: đã chốt hôm nay cộng đang thả nổi, ${dvt()}`, cl.length ? ngang(cl.map(c => [ten(c.t).replace(/&#\d+;/g, ''), d2(c.tong), `Chốt ${tien(c.chot, true)}, thả nổi ${tien(c.noi, true)}`])) : '<p class="ghi">Hôm nay chưa có lệnh.</p>');
    const mas = [...new Set(S.mo.map(m => m.ma))].map(ma => { const d = S.mo.filter(m => m.ma === ma), t = h => d.filter(m => m.h === h).reduce((s, m) => s + m.kl, 0); return { ma, mua: t(1), ban: t(-1), noi: d.reduce((s, m) => s + m.tien, 0), gt: d.reduce((s, m) => s + m.kl * m.nay * (S.ks?.[ma] || 0), 0) }; });
    const rong = S.mo.filter(m => g && m.ma === g.ma).reduce((s, m) => s + m.h * m.kl, 0);
    let rr = '';
    if (g && g.k) {
      const bd = P?.bien_do, ds = [10, 25, 50].map(v => [v, `${v} $`]); if (bd) ds.push([bd.p50, `${so(bd.p50)} $ (biên độ ngày dự kiến)`], [bd.p90, `${so(bd.p90)} $ (ngày rất mạnh)`]); ds.sort((a, b) => a[0] - b[0]);
      rr = bang([['Mã', r => E(r.ma)], ['Mua', r => so(r.mua, 2)], ['Bán', r => so(r.ban, 2)], ['Ròng', r => dau(r.mua - r.ban, 2)], ['Thả nổi', r => T(r.noi)], ['Giá trị / vốn', r => so(r.gt / k.von, 2) + '×']], mas) + `<h3>Nếu vàng chạy thêm</h3>` + bang([['Mức', r => r[1]], ['Giá tăng', r => T(r[0] * rong * g.k)], ['Giá giảm', r => T(-r[0] * rong * g.k)], ['% vốn', r => '±' + so(Math.abs(r[0] * rong * g.k) / k.von * 100, 1) + '%']], ds) + '<p class="ghi" style="margin-top:8px">Tính với lệnh đang mở lúc này. EA lưới mở thêm tầng thì lỗ thật lớn hơn; chưa tính SL/TP.</p>';
    }
    h += the('Rủi ro đang mở', '', S.mo.length ? rr : '<p class="ghi">Không có lệnh đang mở.</p>');
    h += the(`Lệnh đang mở (${S.mo.length})`, '', bang([['Chiến lược', r => ten(r.cl)], ['Chiều', r => r.h > 0 ? 'Mua' : 'Bán', 't'], ['Lot', r => so(r.kl, 2)], ['Giá vào', r => so(r.gia, 2)], ['Giá nay', r => so(r.nay, 2)], ['SL', r => r.sl ? so(r.sl, 2) : '–'], ['TP', r => r.tp ? so(r.tp, 2) : '–'], ['Mở lúc', r => ngayGio(r.t)], ['Lãi/lỗ', r => T(r.tien)]], [...S.mo].sort((a, b) => a.tien - b.tien)), true);
    const kq = P?.kq_hn || [];
    h += the('Bảng chiến lược hôm nay', 'PF, lỗ lớn nhất và thả nổi sâu nhất cập nhật 5 phút một lần', bang([['Chiến lược', r => ten(r.t)], ['Lệnh', r => r.n], ['% thắng', r => r.n ? so(r.thang / r.n * 100) : '–'], ['Đã chốt', r => T(r.chot)], ['Thả nổi', r => T(r.noi)], ['Đang mở', r => r.mo], ['Mua', r => so(r.mua, 2)], ['Bán', r => so(r.ban, 2)], ['PF', r => pf(kq.find(q => q.chien_luoc === r.t)?.pf)], ['Lỗ lớn nhất', r => tien(kq.find(q => q.chien_luoc === r.t)?.lo_lon_nhat)], ['Thả nổi sâu nhất', r => tien(kq.find(q => q.chien_luoc === r.t)?.noi_min)]], cl), true);
    h += the('Lệnh đã đóng hôm nay', S.so_lenh > S.lenh.length ? `${S.lenh.length} lệnh gần nhất trong ${S.so_lenh}` : '', `<div class="loc"><button data-loc="" aria-pressed="${!locCL}">Tất cả</button>${[...new Set(S.lenh.map(r => r.cl))].map(c => `<button data-loc="${E(c)}" aria-pressed="${locCL === c}">${ten(c)}</button>`).join('')}</div>` + bang([['Đóng lúc', r => gio(r.ra)], ['Chiến lược', r => ten(r.cl), 't'], ['Chiều', r => r.h > 0 ? 'Mua' : 'Bán', 't'], ['Lot', r => so(r.kl, 2)], ['Vào', r => so(r.gv, 2)], ['Ra', r => so(r.gr, 2)], ['Giữ', r => phut((r.ra - r.vao) / 6e4)], ['Đóng bằng', r => E(r.ld), 't'], ['Lãi/lỗ', r => T(r.tien)]], S.lenh.filter(r => !locCL || r.cl === locCL).slice(0, 60)), true);
    return h;
  },
  cl() {
    const t = P.tong, c = P.chien_luoc; let h = '';
    h += `<section class="the rong"><h2>Toàn tài khoản</h2><p class="ghi">${so(t.so_lenh)} lệnh đã đóng trong ${t.so_ngay} ngày có giao dịch</p><div class="so">${o1('Lãi/lỗ đã chốt', T(t.tien))}${o1('Tỉ lệ thắng', so(t.ti_le_thang, 1) + '%')}${o1('Profit factor', pf(t.pf), 'Tổng lãi / tổng lỗ')}${o1('Kỳ vọng mỗi lệnh', T(t.ky_vong))}${o1('Thắng TB / thua TB', `${tien(t.tb_thang)} / ${tien(t.tb_thua)}`)}${o1('Lệnh lãi / lỗ lớn nhất', `${tien(t.lai_lon_nhat)} / ${tien(t.lo_lon_nhat)}`)}${o1('Sụt sâu nhất', so(t.sut_max_pct, 1) + '%', t.sut_max_luc ? ngayGio(t.sut_max_luc) : '')}${o1('Sharpe (năm)', so(t.sharpe, 2), t.so_ngay < 60 ? `Mới ${t.so_ngay} ngày, chưa đáng tin` : '')}</div></section>`;
    h += the('Lãi/lỗ theo chiến lược', `Đã chốt từ đầu, ${dvt()}`, ngang(c.filter(r => r.so_lenh).sort((a, b) => b.tien - a.tien).map(r => [ten(r.chien_luoc).replace(/&#\d+;/g, ''), d2(r.tien), `${r.so_lenh} lệnh, thắng ${so(r.ti_le_thang)}%, PF ${pf(r.pf)}`])));
    h += the('Lãi/lỗ theo giờ vào lệnh', `Giờ Việt Nam, ${dvt()}`, cot(P.gio.map(g => [g[0] + 'h', d2(g[2]), `${g[0]}h: ${tien(g[2], true)} ${dvt()}, ${g[1]} lệnh`]), { nua: 1, ten: 'Lãi lỗ theo giờ vào lệnh' }) + gap('gio', 'Xem bảng', bang([['Giờ', r => r[0] + 'h'], ['Lệnh', r => r[1]], ['Lãi/lỗ', r => T(r[2])]], P.gio)));
    h += the('Tính chất từng chiến lược', 'Ngược và thuận: giá của mã đó chạy bao nhiêu USD trong lúc giữ lệnh', bang([['Chiến lược', r => ten(r.chien_luoc)], ['Kiểu', r => KIEU[r.kieu] || E(r.kieu), 't'], ['Lệnh', r => r.so_lenh], ['Lãi/lỗ', r => T(r.tien)], ['% thắng', r => so(r.ti_le_thang)], ['PF', r => pf(r.pf)], ['TB thắng', r => tien(r.tb_thang)], ['TB thua', r => tien(r.tb_thua)], ['Lot TB', r => so(r.kl_tb, 2)], ['Lot max', r => so(r.kl_max, 2)], ['Chồng max', r => r.chong_max], ['Giữ', r => phut(r.giu_tb_phut)], ['% mua', r => so(r.mua_pct)], ['% chạm SL', r => so(r.sl_pct)], ['% chạm TP', r => so(r.tp_pct)], ['Ngược TB', r => so(r.mae_tb, 1)], ['Ngược P90', r => so(r.mae_p90, 1)], ['Thuận TB', r => so(r.mfe_tb, 1)], ['Ăn được % thuận', r => so(r.an_duoc_pct)], ['Thả nổi max/lệnh', r => tien(r.tha_noi_max)], ['Lệnh max / số dư', r => so(r.von_danh_nghia_max_pct) + '%']], c), true);
    for (const [n, v] of Object.entries(P.hanh_vi)) {
      const d = [...(v.xu_huong || []), ...(v.sau_thua || []), ...(v.phien || []).map(r => ({ ...r, nhom: 'Phiên ' + r.nhom }))];
      h += the('Hành vi: ' + ten(n), `Chuỗi thua dài nhất ${v.chuoi_thua_max ?? 0} lệnh${v.sl_quay_lai ? `; ${v.sl_quay_lai[0]}/${v.sl_quay_lai[1]} lần chạm SL rồi giá quay lại đúng hướng trong 4 giờ (SL trung bình ${so(v.sl_kc_tb, 1)} $)` : ''}`, bang([['Nhóm', r => E(r.nhom), 'w'], ['Lệnh', r => r.so_lenh], ['% thắng', r => so(r.ti_le_thang)], ['Lãi/lỗ', r => T(r.tien)]], d));
    }
    return h;
  },
  ls() {
    const n = P.ngay.filter(r => r.so_lenh || Math.abs(r.ca_noi) > 1), x = tinh(), cls = [...new Set(n.flatMap(r => Object.keys(r.cl)))];
    let ls = P.lich_su.map(p => [p[0], d2(p[1])]); const b0 = ls.findIndex(p => p[1]); if (b0 > 1) ls = ls.slice(b0 - 1); if (x) ls = ls.filter(p => p[0] < S.t).concat([[S.t, d2(x.pnl)]]);
    const tot = n.filter(r => r.ca_noi > 0).length, max = n.reduce((a, r) => r.ca_noi > a.ca_noi ? r : a, n[0]), min = n.reduce((a, r) => r.ca_noi < a.ca_noi ? r : a, n[0]);
    return the('Đường PnL từ đầu', `${dvt()}, gồm thả nổi, bỏ nạp/rút`, duong(ls, { nhanX: t => ngay(t + 7 * 36e5), cao: 260, ten: 'PnL tích luỹ', so: v => dau(v, usd ? 2 : 0) + ' ' + dvt() }), true)
      + (n.length ? the('PnL từng ngày', `${dvt()}, gồm thay đổi thả nổi. ${tot}/${n.length} ngày lãi; tốt nhất ${ngay(max.ngay)} ${tien(max.ca_noi, true)}; xấu nhất ${ngay(min.ngay)} ${tien(min.ca_noi, true)}`, cot(n.map(r => [ngay(r.ngay), d2(r.ca_noi), `${ngay(r.ngay)}: ${tien(r.ca_noi, true)} ${dvt()}, chốt ${tien(r.chot, true)}, ${r.so_lenh} lệnh`]), { ten: 'PnL từng ngày' }), true) : '')
      + the('Bảng từng ngày', 'Vốn giảm sâu nhất: từ đỉnh trong ngày, đo theo phút', bang([['Ngày', r => ngay(r.ngay)], ['PnL', r => T(r.ca_noi)], ['% số dư', r => r.so_du_dau > 0 ? dau(r.ca_noi / r.so_du_dau * 100, 2) : '–'], ['Đã chốt', r => T(r.chot)], ['Lệnh', r => r.so_lenh], ['Giảm sâu nhất', r => tien(r.dd)], ['Nạp/rút', r => r.nap ? tien(r.nap, true) : '–'], ['Biên độ vàng', r => r.bien_do == null ? '–' : so(r.bien_do) + ' $'], ['Vàng đổi', r => r.vang == null ? '–' : dau(r.vang, 1) + ' $']], [...n].reverse()), true)
      + the('Đã chốt theo chiến lược từng ngày', dvt(), bang([['Ngày', r => ngay(r.ngay)], ...cls.map(c => [ten(c), r => r.cl[c] == null ? '–' : T(r.cl[c])])], [...n].reverse()), true)
      + the('Thả nổi sâu nhất từng ngày', dvt(), bang([['Ngày', r => ngay(r.ngay)], ...[...new Set(n.flatMap(r => Object.keys(r.noi)))].map(c => [ten(c), r => r.noi[c] == null ? '–' : tien(r.noi[c])])], [...n].reverse()), true);
  },
  nd() {
    const b = P.bien_do, t = P.tt, g = S.gia, dg = P.gia_dong, cung = P.ngay_db === P.hom_nay; let h = '';
    const chay = cung && g?.cao && g.ngay === S.hn ? g.cao - g.thap : null, pc = chay == null ? 0 : Math.min(100, chay / b.p90 * 100);
    const v = [[dg + b.len_p80, 'Vùng xa trên'], [dg + b.len_p50, 'Vùng gần trên'], [dg - b.xuong_p50, 'Vùng gần dưới'], [dg - b.xuong_p80, 'Vùng xa dưới']].map(q => ({ v: q[0], chu: `${q[1]} ${so(q[0])}` }));
    h += the(`Dự kiến ngày ${ngay(P.ngay_db)}`, `Lập từ nến ngày đã đóng, giá đóng ${so(dg, 1)}`, `<div class="so">${o1('Biên độ dự kiến', so(b.p50) + ' $', `80% khả năng: ${so(b.p10)}–${so(b.p90)} $`)}${o1('Hướng', E(P.huong.nghieng))}${o1('Vàng đã chạy', chay == null ? '–' : so(chay) + ' $', chay == null ? '' : so(chay / b.p50 * 100) + '% biên độ dự kiến')}${o1('ATR14', so(b.atr14) + ' $')}</div>${chay == null ? '' : `<div class="thanh"><i class="${chay > b.p90 ? 'x' : chay > b.p50 ? 'v' : ''}" style="width:${pc}%"></i></div><p class="ghi">Thanh đầy là ${so(b.p90)} $ (ngày rất mạnh).</p>`}
    <ul><li>Vùng bán: ${so(dg + b.len_p50)}–${so(dg + b.len_p80)}. Vùng mua: ${so(dg - b.xuong_p80)}–${so(dg - b.xuong_p50)}. Nến H1 đóng ngoài vùng xa thì đứng ngoài.</li><li>Lệnh tay: SL từ ${so(2 * P.atr_m15)} $ trở lên (2 ATR M15)${S.tk && g?.k ? `, lot tối đa ${so(P.cai_dat.rui_ro_moi_lenh_tay_pct / 100 * S.tk.so_du / (2 * P.atr_m15 * g.k), 2)} để mỗi lệnh thua mất ${so(P.cai_dat.rui_ro_moi_lenh_tay_pct)}% số dư` : ''}.</li></ul>`, true);
    let gn = P.gia_hn.slice(); if (g && gn.length && g.t > gn[gn.length - 1][0]) gn.push([g.t, g.bid]);
    h += the('Giá vàng hôm nay và các vùng', 'USD, nến 5 phút', duong(gn, { nhanX: gio, khongSo0: 1, ngang: v, cao: 300, ten: 'Giá vàng hôm nay', so: q => so(q, 2) + ' $' }), true);
    h += the('Giờ vàng chạy mạnh', 'Tổng biên độ nến 5 phút trong mỗi giờ, trung bình 60 ngày, USD', cot([...P.gio_soi_dong].sort((a, c) => (a.gio_vn + 17) % 24 - (c.gio_vn + 17) % 24).map(r => [r.gio_vn + 'h', r.bien_do_tb_1h, `${r.gio_vn}h: ${so(r.bien_do_tb_1h)} $`]), { nua: 1, mau: '--s1', ten: 'Biên độ vàng theo giờ' }));
    const tin = [...P.tin, ...P.tin_sau];
    h += the('Tin USD mạnh và vừa', `Ngày ${ngay(P.ngay_db)} và ngày giao dịch kế tiếp`, (tin.length ? bang([['Giờ VN', r => E(r.gio_vn)], ['Tin', r => E(r.tin), 't w'], ['Mức', r => E(r.muc), 't'], ['Dự báo', r => E(r.du_bao) || '–'], ['Trước', r => E(r.truoc) || '–']], tin) : '<p>Không có tin.</p>') + (P.tin_ghi_chu ? `<p class="ghi">${E(P.tin_ghi_chu)}</p>` : ''));
    if (t && t.open) h += the('Thị trường hôm nay', E(t.xu_huong || ''), `<div class="so">${o1('Mở', so(t.open, 1))}${o1('Cao / thấp', `${so(g?.cao ?? t.high, 1)} / ${so(g?.thap ?? t.low, 1)}`)}${o1('RSI14 D1', so(t.rsi14))}${o1('EMA20 / 50 / 200', `${so(t.ema20)} / ${so(t.ema50)} / ${so(t.ema200)}`)}</div>` + bang([['Phiên', r => E(r.phien)], ['Giờ VN', r => E(r.gio_vn)], ['Biên độ', r => so(r.bien_do, 1) + ' $'], ['Đổi', r => dau(r.doi, 1) + ' $']], t.phien || []));
    const doi = s => E(String(s).replace(/hôm nay/g, 'ngày trước').replace('Hôm nay', 'Ngày trước'));
    h += the('Các mức giá', 'Tính từ ngày giao dịch trước', bang([['Mức', r => doi(r.muc)], ['Giá', r => so(r.gia, 1)], ['Cách giá hiện tại', r => dau(r.gia - (g?.bid ?? dg), 1)]], P.muc_gia));
    h += the('Thống kê hướng', `Trên ${so(P.huong.n)} ngày, ${so(P.huong.co_so, 1)}% ngày tăng. Chỉ hiện các điều kiện đang đúng.`, bang([['Điều kiện', r => doi(r.dieu_kien), 'w'], ['Số ngày', r => so(r.n)], ['% ngày sau tăng', r => so(r.len_pct, 1)], ['p', r => so(r.p, 3)], ['Tin cậy', r => r.co_y_nghia ? 'Có' : 'Không']], P.huong.bang.filter(r => r.khop_hom_nay)));
    h += the('Chấm các dự báo trước', `Khi kiểm tra trên ${b.n_kiem_tra} ngày, vùng 80% chứa ${so(b.phu_80_kiem_tra)}% số ngày; sai số trung bình ${so(b.sai_so_mo_hinh)} $`, bang([['Ngày', r => E(r.ngay.slice(8) + '/' + r.ngay.slice(5, 7))], ['Dự báo $', r => E(r.du_bao)], ['Thực tế $', r => so(r.thuc_te)], ['Trong vùng', r => r.trong_vung ? 'Có' : 'Không'], ['Hướng', r => E(r.dung_huong)]], [...P.cham].sort((a, c) => c.ngay.localeCompare(a.ngay))));
    return h;
  },
  lk() {
    const M = { 1: 'Sửa ngay', 2: 'Nên làm', 3: 'Cân nhắc' };
    return the('Lời khuyên', `Theo quy tắc, tính lúc ${gio(P.luc)}`, P.loi_khuyen.map(x => `<div class="lk"><span class="muc m${x.muc}">${M[x.muc]}</span><div><p><b>${ten(x.doi_tuong)}:</b> ${E(x.de_xuat)}</p><p>${E(x.van_de)}</p></div></div>`).join('') || '<p>Không phát hiện điểm cần chỉnh.</p>', true);
  }
};

/* ---------- vẽ + trạng thái ---------- */
function ve() {
  if (!S) return;
  anTip(); HINH.length = 0; soBang = 0;
  const cuon = [...document.querySelectorAll('.cuon')].map(e => e.scrollLeft);
  $('#tab').innerHTML = Object.entries(TAB).map(([k, v]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${v}</button>`).join(''); $('#app').dataset.tab = tab;
  $('#dv').textContent = dvt();
  if (tab === 'tt' ? !S.tk : !P) $('#ruot').innerHTML = `<section class="the rong"><p>${S.tk || P ? 'Đang chờ bản phân tích đầu tiên (khoảng 1 phút).' : 'Chưa có số liệu tài khoản. Mở MT5 trên máy tính rồi chờ khoảng 1 phút.'}</p></section>`;
  else $('#ruot').innerHTML = VE[tab]();
  document.querySelectorAll('.cuon').forEach((e, i) => { if (cuon[i]) e.scrollLeft = cuon[i]; });
  trangThai();
}
function trangThai() {
  if (!S) return;
  const tre = Math.max(0, (Date.now() - S.t) / 1000), i = $('#cham'), c = $('#canh');
  const lau = tre < 90 ? `${Math.round(tre)} giây trước` : tre < 5400 ? `${Math.round(tre / 60)} phút trước` : `lúc ${ngayGio(S.t)}`;
  let m = '', k = 'ok';
  if (tre > 420) { k = 'loi'; m = `Số liệu dừng từ ${ngayGio(S.t)}. Máy tính đang tắt, ngủ, mất mạng, hoặc bộ đẩy đã dừng.`; }
  else if (S.tt === 'mt5_tat') { k = 'loi'; m = 'MT5 trên máy tính đang tắt.'; }
  else if (S.tt === 'sai_tk') { k = 'loi'; m = 'MT5 đang đăng nhập tài khoản khác nên không lấy số liệu.'; }
  else if (S.tt === 'mat_ket_noi') { k = 'cham'; m = 'MT5 đang mất kết nối máy chủ, số liệu có thể cũ.'; }
  else if (S.du_ls === false) { k = 'cham'; m = 'MT5 chưa tải đủ lịch sử lệnh, số đã chốt có thể thiếu.'; }
  else if (loiMang > 2) { k = 'cham'; m = 'Không tải được số liệu mới từ GitHub, đang thử lại.'; }
  i.className = k; $('#ttchu').textContent = 'Cập nhật ' + lau; c.hidden = !m; c.textContent = m;
  const x = S.tk && tinh(); $('#mini').innerHTML = x && x.homNay != null ? T(x.homNay) + ' ' + dvt() : ''; document.title = x && x.homNay != null && tre <= 420 ? `${tien(x.homNay, true)} ${dvt()} · PnL` : 'Theo dõi PnL';
}
async function tai() {
  if (dangTai || !khoa) return; dangTai = true;
  try {
    const m = await giai(await taiGoi('l'), 'l', khoa); let moi = !S || m.t > S.t;
    if (moi) { S = m; }
    if (S.vp && S.vp !== vp) { const q = await giai(await taiGoi('p'), 'p', khoa); if (!P || q.luc >= P.luc) P = q; vp = S.vp; moi = true; }
    loiMang = 0;
    const chon = getSelection && String(getSelection()); if (moi && !chon) ve();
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
$('#ruot').addEventListener('toggle', e => { const g = e.target.dataset?.g; if (g) e.target.open ? moRong.add(g) : moRong.delete(g); }, true);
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
