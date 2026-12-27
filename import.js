/**
 * Assigned Cash App import
 *
 * Local parsers for Cash App monthly PDF statements and CSV exports.
 * No network fetch is required; statements stay on the device.
 *
 * Browser:
 *   <script src="import.js"></script>
 *   const rows = await AssignedImport.parseCashAppPdf(arrayBuffer, file.name);
 *   const csvRows = AssignedImport.parseCashAppCsv(text, file.name);
 *
 * Each transaction:
 *   { date, payee, memo, amount, fee, type, source, account, savings, internal }
 * Signed amounts: money in positive, money out negative.
 */
(function (root) {
  "use strict";

  const MONTHS = {
    january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
    july: "07", august: "08", september: "09", october: "10", november: "11", december: "12",
    jan: "01", feb: "02", mar: "03", apr: "04", jun: "06", jul: "07", aug: "08",
    sep: "09", oct: "10", nov: "11", dec: "12"
  };
  const MONTH_RE = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
  const SKIP_STATUS = /^(FAILED|CANCELED|CANCELLED|DECLINED)$/i;

  function latin1(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  function asBytes(data) {
    if (!data) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    throw new Error("PDF data must be an ArrayBuffer or typed array");
  }

  function looksLikeSavings(filename, text) {
    if (/savings/i.test(filename || "")) return true;
    return /savings\s+(account\s+)?statement|cash app savings|savings balance/i.test(text || "");
  }

  function isInternalCashAppMove(tx) {
    const blob = [tx && tx.payee, tx && tx.memo, tx && tx.type, tx && tx.notes, tx && tx.account]
      .map((x) => String(x || ""))
      .join(" ")
      .toLowerCase();
    if (/canceled|cancelled|voided|declined|failed/.test(blob)) return false;
    if (/\batm\b|instant transfer|visa debit|mastercard debit|cash app card|loan drawdown|loan repayment|borrow/.test(blob)) {
      return false;
    }
    if (/to savings|from savings|paycheck:\s*transfer to savings|from spending|to spending/.test(blob)) return true;
    if ((tx && tx.savings) && /transfer/.test(blob) && /spending|cash balance|savings/.test(blob)) return true;
    return false;
  }

  function parseMoney(value) {
    let s = String(value == null ? "" : value).trim();
    if (!s) return NaN;
    let sign = 1;
    if (/^\(.*\)$/.test(s)) {
      sign = -1;
      s = s.slice(1, -1);
    }
    if (/\+/.test(s)) sign = 1;
    if (/-/.test(s) || /−/.test(s)) sign = -1;
    s = s.replace(/[^0-9.]/g, "");
    if (!s) return NaN;
    const n = Number(s);
    return isFinite(n) ? sign * n : NaN;
  }

  function parseFee(value) {
    const n = parseMoney(value);
    return isFinite(n) ? Math.abs(n) : 0;
  }

  function isoDate(year, month, day) {
    const y = String(year);
    const m = String(month).padStart(2, "0");
    const d = String(day).padStart(2, "0");
    if (!/^\d{4}$/.test(y)) return "";
    if (!(Number(m) >= 1 && Number(m) <= 12)) return "";
    if (!(Number(d) >= 1 && Number(d) <= 31)) return "";
    return y + "-" + m + "-" + d;
  }

  function normDate(value, fallbackYear) {
    const s = String(value || "").trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (m) {
      const y = m[3].length === 2 ? "20" + m[3] : m[3];
      return isoDate(y, m[1], m[2]);
    }
    m = s.match(new RegExp("^(" + MONTH_RE + ")\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?", "i"));
    if (m) {
      const mm = MONTHS[m[1].toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()];
      const year = m[3] || fallbackYear;
      if (!mm || !year) return "";
      return isoDate(year, mm, m[2]);
    }
    return "";
  }

  function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let cur = "";
    let quoted = false;
    const src = String(text || "").replace(/^\uFEFF/, "");
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"') {
          if (src[i + 1] === '"') {
            cur += '"';
            i++;
          } else quoted = false;
        } else cur += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") {
        row.push(cur);
        cur = "";
      } else if (c === "\n") {
        row.push(cur);
        rows.push(row);
        row = [];
        cur = "";
      } else if (c !== "\r") cur += c;
    }
    if (cur || row.length) {
      row.push(cur);
      rows.push(row);
    }
    return rows.filter((r) => r.some((x) => String(x).trim()));
  }

  function headerIndex(headers, names) {
    const lower = headers.map((h) => String(h || "").trim().toLowerCase());
    for (const name of names) {
      const i = lower.findIndex((h) => h === name);
      if (i >= 0) return i;
    }
    for (const name of names) {
      const i = lower.findIndex((h) => h.includes(name));
      if (i >= 0) return i;
    }
    return -1;
  }

  function parseCashAppCsv(text, filename) {
    const rows = parseCsvRows(text);
    if (rows.length < 2) return [];
    const headers = rows[0];
    const iDate = headerIndex(headers, ["date"]);
    const iAmount = headerIndex(headers, ["net amount", "amount"]);
    const iGross = headerIndex(headers, ["amount"]);
    const iNet = headerIndex(headers, ["net amount"]);
    const iFee = headerIndex(headers, ["fee"]);
    const iPayee = headerIndex(headers, ["name of sender/receiver", "name of sender", "payee", "name", "description"]);
    const iNotes = headerIndex(headers, ["notes", "memo", "note"]);
    const iType = headerIndex(headers, ["transaction type", "type"]);
    const iStatus = headerIndex(headers, ["status"]);
    const iAccount = headerIndex(headers, ["account"]);
    const source = filename || "Cash App CSV";
    const out = [];
    if (iDate < 0 || (iAmount < 0 && iGross < 0 && iNet < 0)) return out;

    for (const row of rows.slice(1)) {
      const status = iStatus >= 0 ? String(row[iStatus] || "").trim() : "";
      if (status && SKIP_STATUS.test(status)) continue;
      const date = normDate(row[iDate]);
      const netRaw = iNet >= 0 ? row[iNet] : "";
      const amountRaw = String(netRaw || "").trim() ? netRaw : (iAmount >= 0 ? row[iAmount] : row[iGross]);
      const amount = parseMoney(amountRaw);
      if (!date || !isFinite(amount)) continue;
      const payee = String((iPayee >= 0 && row[iPayee]) || (iNotes >= 0 && row[iNotes]) || (iType >= 0 && row[iType]) || "Cash App").trim();
      const memo = String((iNotes >= 0 && row[iNotes]) || "").trim();
      const type = String((iType >= 0 && row[iType]) || "").trim();
      const account = String((iAccount >= 0 && row[iAccount]) || "").trim();
      const fee = iFee >= 0 ? parseFee(row[iFee]) : 0;
      const savings = looksLikeSavings(filename, account + " " + type + " " + memo + " " + payee);
      const tx = {
        date,
        payee: payee || "Cash App",
        memo,
        amount,
        fee,
        type,
        source,
        account: account || (savings ? "Cash App Savings" : "Cash App"),
        savings
      };
      tx.internal = isInternalCashAppMove(tx);
      tx.feeIncluded = !!(iNet >= 0 && String(netRaw || "").trim());
      out.push(tx);
    }
    return out;
  }

  function isZlibHeader(bytes) {
    if (!bytes || bytes.length < 2) return false;
    const cmf = bytes[0];
    const flg = bytes[1];
    return (cmf & 0x0f) === 8 && ((cmf << 8) + flg) % 31 === 0;
  }

  async function decompressWith(format, bytes) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("DecompressionStream is not available");
    }
    const ds = new DecompressionStream(format);
    const copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (typeof Blob === "function") {
      const stream = new Blob([copy]).stream().pipeThrough(ds);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    const stream = new Response(copy).body.pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function inflatePdfStream(bytes) {
    const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const order = isZlibHeader(input) ? ["deflate", "deflate-raw"] : ["deflate-raw", "deflate"];
    let lastError = null;
    for (const format of order) {
      try {
        return await decompressWith(format, input);
      } catch (err) {
        lastError = err;
      }
    }
    if (isZlibHeader(input) && input.length > 6) {
      try {
        return await decompressWith("deflate-raw", input.subarray(2, input.length - 4));
      } catch (err) {
        lastError = err;
      }
    }
    if (typeof process !== "undefined" && process.versions && process.versions.node) {
      try {
        const zlib = await import("zlib");
        try {
          return new Uint8Array(zlib.inflateSync(input));
        } catch (err) {
          return new Uint8Array(zlib.inflateRawSync(input));
        }
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error("Could not inflate PDF stream");
  }

  function undoPngPredictor(bytes, colors, columns, bpc) {
    const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
    const rowLen = Math.ceil((colors * columns * bpc) / 8);
    const stride = rowLen + 1;
    if (!rowLen || bytes.length < stride) return bytes;
    const rows = Math.floor(bytes.length / stride);
    const out = new Uint8Array(rows * rowLen);
    let prev = new Uint8Array(rowLen);
    for (let r = 0; r < rows; r++) {
      const filter = bytes[r * stride];
      const src = bytes.subarray(r * stride + 1, r * stride + 1 + rowLen);
      const dest = out.subarray(r * rowLen, r * rowLen + rowLen);
      for (let i = 0; i < rowLen; i++) {
        const left = i >= bpp ? dest[i - bpp] : 0;
        const up = prev[i];
        const upLeft = i >= bpp ? prev[i - bpp] : 0;
        let val = src[i];
        if (filter === 1) val = (val + left) & 255;
        else if (filter === 2) val = (val + up) & 255;
        else if (filter === 3) val = (val + Math.floor((left + up) / 2)) & 255;
        else if (filter === 4) {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - upLeft);
          const pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          val = (val + pr) & 255;
        }
        dest[i] = val;
      }
      prev = dest;
    }
    return out;
  }

  function skipWs(src, i) {
    while (i < src.length) {
      const c = src[i];
      if (c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0") {
        i++;
        continue;
      }
      if (c === "%") {
        while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i++;
        continue;
      }
      break;
    }
    return i;
  }

  function parsePdfLiteral(src, i) {
    const bytes = [];
    i++;
    let depth = 1;
    while (i < src.length && depth) {
      const ch = src[i];
      if (ch === "\\") {
        i++;
        if (i >= src.length) break;
        const e = src[i];
        if (e === "n") bytes.push(10);
        else if (e === "r") bytes.push(13);
        else if (e === "t") bytes.push(9);
        else if (e === "b") bytes.push(8);
        else if (e === "f") bytes.push(12);
        else if (e === "(" || e === ")" || e === "\\") bytes.push(e.charCodeAt(0));
        else if (e >= "0" && e <= "7") {
          let oct = e;
          if (src[i + 1] >= "0" && src[i + 1] <= "7") oct += src[++i];
          if (src[i + 1] >= "0" && src[i + 1] <= "7") oct += src[++i];
          bytes.push(parseInt(oct, 8) & 255);
        } else if (e === "\r") {
          if (src[i + 1] === "\n") i++;
        } else if (e !== "\n") bytes.push(e.charCodeAt(0) & 255);
        i++;
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (!depth) {
          i++;
          break;
        }
      }
      if (depth) bytes.push(src.charCodeAt(i) & 255);
      i++;
    }
    return { bytes, i };
  }

  function parsePdfHex(src, i) {
    i++;
    let hex = "";
    while (i < src.length && src[i] !== ">") {
      if (/[0-9A-Fa-f]/.test(src[i])) hex += src[i];
      i++;
    }
    if (src[i] === ">") i++;
    if (hex.length % 2) hex += "0";
    const bytes = [];
    for (let n = 0; n < hex.length; n += 2) bytes.push(parseInt(hex.slice(n, n + 2), 16));
    return { bytes, i };
  }

  function parsePdfName(src, i) {
    i++;
    let name = "";
    while (i < src.length && !/[\s\[\]()<>{}/%]/.test(src[i])) {
      if (src[i] === "#" && /[0-9A-Fa-f]{2}/.test(src.slice(i + 1, i + 3))) {
        name += String.fromCharCode(parseInt(src.slice(i + 1, i + 3), 16));
        i += 3;
      } else name += src[i++];
    }
    return { name, i };
  }

  function parsePdfValue(src, i) {
    i = skipWs(src, i);
    if (i >= src.length) return { value: null, i };
    const c = src[i];
    if (c === "/") {
      const n = parsePdfName(src, i);
      return { value: { type: "name", name: n.name }, i: n.i };
    }
    if (c === "(") {
      const lit = parsePdfLiteral(src, i);
      return { value: { type: "string", bytes: lit.bytes }, i: lit.i };
    }
    if (c === "<" && src[i + 1] === "<") {
      i += 2;
      const dict = {};
      while (i < src.length) {
        i = skipWs(src, i);
        if (src[i] === ">" && src[i + 1] === ">") {
          i += 2;
          break;
        }
        if (src[i] !== "/") break;
        const key = parsePdfName(src, i);
        const val = parsePdfValue(src, key.i);
        dict[key.name] = val.value;
        i = val.i;
      }
      return { value: { type: "dict", dict }, i };
    }
    if (c === "<") {
      const hex = parsePdfHex(src, i);
      return { value: { type: "string", bytes: hex.bytes }, i: hex.i };
    }
    if (c === "[") {
      i++;
      const arr = [];
      while (i < src.length) {
        i = skipWs(src, i);
        if (src[i] === "]") {
          i++;
          break;
        }
        const val = parsePdfValue(src, i);
        arr.push(val.value);
        i = val.i;
      }
      return { value: { type: "array", items: arr }, i };
    }
    if (src.startsWith("true", i) && !/[A-Za-z]/.test(src[i + 4] || "")) return { value: { type: "bool", value: true }, i: i + 4 };
    if (src.startsWith("false", i) && !/[A-Za-z]/.test(src[i + 5] || "")) return { value: { type: "bool", value: false }, i: i + 5 };
    if (src.startsWith("null", i) && !/[A-Za-z]/.test(src[i + 4] || "")) return { value: { type: "null" }, i: i + 4 };
    const num = src.slice(i).match(/^[+-]?(?:\d+\.\d*|\.\d+|\d+)/);
    if (num) {
      const after = i + num[0].length;
      const ref = src.slice(after).match(/^\s+(\d+)\s+R\b/);
      if (ref && /^\d+$/.test(num[0])) {
        return { value: { type: "ref", id: Number(num[0]), gen: Number(ref[1]) }, i: after + ref[0].length };
      }
      return { value: { type: "num", value: Number(num[0]) }, i: after };
    }
    return { value: null, i: i + 1 };
  }

  function dictGet(dict, key) {
    return dict && dict.dict ? dict.dict[key] : dict ? dict[key] : undefined;
  }

  async function loadPdfObjects(bytes) {
    const raw = latin1(bytes);
    const objects = {};

    async function readObjectAt(offset) {
      let i = skipWs(raw, offset);
      const head = raw.slice(i).match(/^(\d+)\s+(\d+)\s+obj/);
      if (!head) return null;
      const id = Number(head[1]);
      i += head[0].length;
      const parsed = parsePdfValue(raw, i);
      i = parsed.i;
      i = skipWs(raw, i);
      let streamBytes = null;
      if (raw.startsWith("stream", i) && parsed.value && parsed.value.type === "dict") {
        i += 6;
        if (raw[i] === "\r") i++;
        if (raw[i] === "\n") i++;
        let length = dictGet(parsed.value, "Length");
        if (length && length.type === "ref") {
          const lenObj = objects[length.id] || (await readObjectAt(findObjectOffset(length.id)));
          length = lenObj && lenObj.value;
        }
        const len = length && length.type === "num" ? length.value : raw.indexOf("endstream", i) - i;
        streamBytes = bytes.subarray(i, i + Math.max(0, len));
      }
      objects[id] = { id, value: parsed.value, streamBytes };
      return objects[id];
    }

    function findObjectOffset(id) {
      const re = new RegExp("(?:^|[\\r\\n])" + id + "\\s+0\\s+obj");
      const m = re.exec(raw);
      return m ? m.index + (m[0][0] === "\n" || m[0][0] === "\r" ? 1 : 0) : -1;
    }

    async function decodeStream(obj) {
      if (!obj || !obj.streamBytes) return new Uint8Array(0);
      const dict = obj.value && obj.value.type === "dict" ? obj.value.dict : {};
      let data = obj.streamBytes;
      const filter = dict.Filter;
      const filters = !filter ? [] : filter.type === "array" ? filter.items.map((x) => x.name) : [filter.name];
      for (const name of filters) {
        if (name === "FlateDecode" || name === "Fl") data = await inflatePdfStream(data);
        else throw new Error("Unsupported PDF filter: " + name);
      }
      let parms = dict.DecodeParms || dict.DP;
      if (parms && parms.type === "ref") {
        const pobj = await resolve(parms);
        parms = pobj && pobj.value;
      }
      if (parms && parms.type === "array") parms = parms.items[0];
      if (parms && parms.type === "dict") {
        const predictor = dictGet(parms, "Predictor");
        const pred = predictor && predictor.type === "num" ? predictor.value : 1;
        if (pred >= 10) {
          const colors = (dictGet(parms, "Colors") || {}).value || 1;
          const columns = (dictGet(parms, "Columns") || {}).value || 1;
          const bpc = (dictGet(parms, "BitsPerComponent") || {}).value || 8;
          data = undoPngPredictor(data, colors, columns, bpc);
        }
      }
      obj.decoded = data;
      return data;
    }

    async function resolve(value) {
      if (!value) return null;
      if (value.type !== "ref") return { value, decoded: null };
      if (!objects[value.id]) {
        const off = xref[value.id];
        if (off != null && off >= 0) await readObjectAt(off);
        else {
          const scanned = findObjectOffset(value.id);
          if (scanned >= 0) await readObjectAt(scanned);
        }
      }
      const obj = objects[value.id];
      if (obj && obj.streamBytes && !obj.decoded) await decodeStream(obj);
      return obj || null;
    }

    const xref = {};
    const startMatch = raw.lastIndexOf("startxref");
    let trailer = null;
    if (startMatch >= 0) {
      const xrefPos = Number((raw.slice(startMatch + 9).match(/\d+/) || [])[0]);
      if (isFinite(xrefPos)) {
        let i = skipWs(raw, xrefPos);
        if (raw.startsWith("xref", i)) {
          i += 4;
          while (i < raw.length) {
            i = skipWs(raw, i);
            if (raw.startsWith("trailer", i)) {
              i += 7;
              trailer = parsePdfValue(raw, i).value;
              break;
            }
            const sec = raw.slice(i).match(/^(\d+)\s+(\d+)/);
            if (!sec) break;
            let objId = Number(sec[1]);
            const count = Number(sec[2]);
            i += sec[0].length;
            for (let n = 0; n < count; n++) {
              const ent = raw.slice(i).match(/^(\d{10})\s+(\d{5})\s+([nf])/);
              if (ent && ent[3] === "n") xref[objId] = Number(ent[1]);
              objId++;
              i += ent ? ent[0].length : 1;
              while (raw[i] === "\r" || raw[i] === "\n" || raw[i] === " ") i++;
            }
          }
        } else {
          const obj = await readObjectAt(xrefPos);
          if (obj) {
            await decodeStream(obj);
            trailer = obj.value;
            const data = obj.decoded || new Uint8Array(0);
            const size = dictGet(obj.value, "Size");
            const w = dictGet(obj.value, "W");
            const index = dictGet(obj.value, "Index");
            const widths = w && w.items ? w.items.map((x) => x.value) : [1, 2, 1];
            const sections = index && index.items ? index.items.map((x) => x.value) : [0, size && size.value ? size.value : 0];
            let p = 0;
            const readField = (width) => {
              let n = 0;
              for (let k = 0; k < width; k++) n = (n << 8) | (data[p++] || 0);
              return n;
            };
            for (let s = 0; s < sections.length; s += 2) {
              let id = sections[s];
              const count = sections[s + 1];
              for (let n = 0; n < count; n++) {
                const type = widths[0] ? readField(widths[0]) : 1;
                const f2 = readField(widths[1] || 0);
                const f3 = readField(widths[2] || 0);
                if (type === 1) xref[id] = f2;
                id++;
              }
            }
          }
        }
      }
    }

    if (!Object.keys(xref).length) {
      const re = /(?:^|[\r\n])(\d+)\s+0\s+obj/g;
      let m;
      while ((m = re.exec(raw))) xref[Number(m[1])] = m.index + (m[0][0] === "\n" || m[0][0] === "\r" ? 1 : 0);
    }

    for (const id of Object.keys(xref)) {
      if (!objects[id]) await readObjectAt(xref[id]);
    }

    if (!trailer) {
      const t = raw.lastIndexOf("trailer");
      if (t >= 0) trailer = parsePdfValue(raw, t + 7).value;
    }

    return { raw, objects, xref, trailer, resolve, decodeStream };
  }

  function utf16Be(bytes) {
    let s = "";
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    if (bytes.length % 2) s += String.fromCharCode(bytes[bytes.length - 1]);
    return s;
  }

  function decodeCmapDest(hex) {
    const bytes = [];
    const clean = hex.length % 2 ? hex + "0" : hex;
    for (let i = 0; i < clean.length; i += 2) bytes.push(parseInt(clean.slice(i, i + 2), 16));
    if (bytes.length <= 1) return String.fromCharCode(bytes[0] || 0);
    if (bytes.length === 2) return String.fromCharCode((bytes[0] << 8) | bytes[1]);
    return utf16Be(bytes);
  }

  function parseToUnicode(text) {
    const cmap = { map: {}, wide: true };
    const space = [...text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)];
    for (const block of space) {
      const hexes = [...block[1].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
      if (hexes[0] && hexes[0].length <= 2) cmap.wide = false;
    }
    for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      const pairs = [...block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)];
      for (const p of pairs) cmap.map[parseInt(p[1], 16)] = decodeCmapDest(p[2]);
    }
    for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      const lines = block[1].split(/\n/);
      for (const line of lines) {
        const arr = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[(.*)\]/);
        if (arr) {
          const start = parseInt(arr[1], 16);
          const dests = [...arr[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
          dests.forEach((d, idx) => {
            cmap.map[start + idx] = decodeCmapDest(d);
          });
          continue;
        }
        const trip = [...line.matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
        if (trip.length >= 3) {
          const start = parseInt(trip[0], 16);
          const end = parseInt(trip[1], 16);
          const dest = parseInt(trip[2], 16);
          const width = trip[2].length;
          for (let n = start; n <= end; n++) {
            const code = dest + (n - start);
            cmap.map[n] = decodeCmapDest(code.toString(16).padStart(width, "0"));
          }
        }
      }
    }
    return cmap;
  }

  function decodeTextBytes(bytes, font) {
    if (!bytes || !bytes.length) return "";
    const cmap = font && font.cmap;
    if (cmap && cmap.wide) {
      let s = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        const cid = (bytes[i] << 8) | bytes[i + 1];
        s += cmap.map[cid] != null ? cmap.map[cid] : "";
      }
      return s;
    }
    if (cmap) {
      let s = "";
      for (let i = 0; i < bytes.length; i++) s += cmap.map[bytes[i]] != null ? cmap.map[bytes[i]] : String.fromCharCode(bytes[i]);
      return s;
    }
    if (font && font.identity) {
      let s = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      return s;
    }
    return latin1(bytes);
  }

  function multiply(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }

  function apply(m, x, y) {
    return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
  }

  function tokenizeContent(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      i = skipWs(src, i);
      if (i >= src.length) break;
      const c = src[i];
      if (c === "(") {
        const lit = parsePdfLiteral(src, i);
        tokens.push({ type: "string", bytes: lit.bytes });
        i = lit.i;
        continue;
      }
      if (c === "<" && src[i + 1] !== "<") {
        const hex = parsePdfHex(src, i);
        tokens.push({ type: "string", bytes: hex.bytes });
        i = hex.i;
        continue;
      }
      if (c === "[" || c === "]" || c === "{" || c === "}") {
        tokens.push({ type: "sym", value: c });
        i++;
        continue;
      }
      if (c === "/") {
        const n = parsePdfName(src, i);
        tokens.push({ type: "name", value: n.name });
        i = n.i;
        continue;
      }
      const num = src.slice(i).match(/^[+-]?(?:\d+\.\d*|\.\d+|\d+)/);
      if (num) {
        tokens.push({ type: "num", value: Number(num[0]) });
        i += num[0].length;
        continue;
      }
      const op = src.slice(i).match(/^[A-Za-z*'"0-9]+/);
      if (op) {
        tokens.push({ type: "op", value: op[0] });
        i += op[0].length;
        continue;
      }
      i++;
    }
    return tokens;
  }

  function extractItems(content, fonts) {
    const tokens = tokenizeContent(content);
    const items = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    let tm = [1, 0, 0, 1, 0, 0];
    let tlm = [1, 0, 0, 1, 0, 0];
    let fontName = "";
    let fontSize = 1;
    let leading = 0;
    let i = 0;

    function currentFont() {
      return fonts[fontName] || fonts[Object.keys(fonts)[0]] || { cmap: null };
    }

    function show(bytes) {
      const text = decodeTextBytes(bytes, currentFont());
      if (!text) return;
      const p = apply(ctm, tm[4], tm[5]);
      items.push({ x: p.x, y: p.y, text, font: fontName, size: fontSize });
      tm = multiply(tm, [1, 0, 0, 1, text.length * fontSize * 0.5, 0]);
    }

    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok.type === "op") {
        const op = tok.value;
        if (op === "q") stack.push(ctm.slice());
        else if (op === "Q") ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
        else if (op === "cm") {
          const nums = takeNums(tokens, i, 6);
          if (nums) ctm = multiply(ctm, nums);
        } else if (op === "BT") {
          tm = [1, 0, 0, 1, 0, 0];
          tlm = tm.slice();
        } else if (op === "ET") {
          /* end text */
        } else if (op === "Tf") {
          const prev = tokens[i - 2];
          const size = tokens[i - 1];
          if (prev && prev.type === "name") fontName = prev.value;
          if (size && size.type === "num") fontSize = size.value;
        } else if (op === "Tm") {
          const nums = takeNums(tokens, i, 6);
          if (nums) {
            tm = nums;
            tlm = nums.slice();
          }
        } else if (op === "Td" || op === "TD") {
          const nums = takeNums(tokens, i, 2);
          if (nums) {
            if (op === "TD") leading = -nums[1];
            tlm = multiply(tlm, [1, 0, 0, 1, nums[0], nums[1]]);
            tm = tlm.slice();
          }
        } else if (op === "T*") {
          tlm = multiply(tlm, [1, 0, 0, 1, 0, -leading]);
          tm = tlm.slice();
        } else if (op === "TL") {
          const n = tokens[i - 1];
          if (n && n.type === "num") leading = n.value;
        } else if (op === "Tj" || op === "'" || op === '"') {
          if (op === "'" || op === '"') {
            tlm = multiply(tlm, [1, 0, 0, 1, 0, -leading]);
            tm = tlm.slice();
          }
          const str = op === '"' ? tokens[i - 1] : tokens[i - 1];
          if (str && str.type === "string") show(str.bytes);
        } else if (op === "TJ") {
          const arr = [];
          for (let k = i - 1; k >= 0 && tokens[k].type !== "sym"; k--) arr.push(tokens[k]);
          // TJ array is collected below if we stored it; handle inline by scanning back to '['
          let start = i - 1;
          while (start >= 0 && !(tokens[start].type === "sym" && tokens[start].value === "[")) start--;
          let text = "";
          for (let k = start + 1; k < i; k++) {
            if (tokens[k].type === "string") text += decodeTextBytes(tokens[k].bytes, currentFont());
          }
          if (text) {
            const p = apply(ctm, tm[4], tm[5]);
            items.push({ x: p.x, y: p.y, text, font: fontName, size: fontSize });
          }
        }
      }
      i++;
    }
    return items;
  }

  function takeNums(tokens, opIndex, count) {
    const nums = [];
    for (let k = opIndex - count; k < opIndex; k++) {
      if (!tokens[k] || tokens[k].type !== "num") return null;
      nums.push(tokens[k].value);
    }
    return nums;
  }

  function groupLines(items) {
    const sorted = items.slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const item of sorted) {
      const line = lines.find((l) => Math.abs(l.y - item.y) < 1.8);
      if (line) line.items.push(item);
      else lines.push({ y: item.y, items: [item] });
    }
    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      line.text = joinLineText(line.items);
    }
    return lines;
  }

  function joinLineText(items) {
    let out = "";
    let last = null;
    for (const item of items) {
      if (last) {
        const gap = item.x - (last.x + Math.max(4, last.text.length * last.size * 0.45));
        out += gap > 1.5 ? " " : "";
      }
      out += item.text;
      last = item;
    }
    return out.replace(/\s+/g, " ").trim();
  }

  async function pageFonts(pdf, resources) {
    const fonts = {};
    let fontDict = resources && dictGet(resources, "Font");
    if (fontDict && fontDict.type === "ref") {
      const obj = await pdf.resolve(fontDict);
      fontDict = obj && obj.value;
    }
    if (!fontDict || fontDict.type !== "dict") return fonts;
    for (const name of Object.keys(fontDict.dict)) {
      let fontVal = fontDict.dict[name];
      let fontObj = fontVal;
      if (fontVal && fontVal.type === "ref") fontObj = (await pdf.resolve(fontVal) || {}).value;
      const info = { cmap: null, identity: false };
      if (fontObj && fontObj.type === "dict") {
        const encoding = dictGet(fontObj, "Encoding");
        if (encoding && encoding.type === "name" && /Identity/i.test(encoding.name)) info.identity = true;
        const subtype = dictGet(fontObj, "Subtype");
        if (subtype && subtype.name === "Type0") info.identity = true;
        let toUnicode = dictGet(fontObj, "ToUnicode");
        if (toUnicode) {
          const uni = await pdf.resolve(toUnicode);
          const decoded = uni && (uni.decoded || (await pdf.decodeStream(uni)));
          if (decoded && decoded.length) info.cmap = parseToUnicode(latin1(decoded));
        }
      }
      fonts[name] = info;
    }
    return fonts;
  }

  async function pageContentBytes(pdf, pageDict) {
    let contents = dictGet(pageDict, "Contents");
    if (!contents) return "";
    const parts = [];
    const list = contents.type === "array" ? contents.items : [contents];
    for (const item of list) {
      const obj = await pdf.resolve(item);
      if (!obj) continue;
      const decoded = obj.decoded || (await pdf.decodeStream(obj));
      parts.push(latin1(decoded || new Uint8Array(0)));
    }
    return parts.join("\n");
  }

  async function walkPages(pdf, nodeRef, pages) {
    const obj = await pdf.resolve(nodeRef);
    if (!obj || !obj.value || obj.value.type !== "dict") return;
    const type = dictGet(obj.value, "Type");
    const typeName = type && type.name;
    if (typeName === "Pages" || dictGet(obj.value, "Kids")) {
      const kids = dictGet(obj.value, "Kids");
      if (kids && kids.items) {
        for (const kid of kids.items) await walkPages(pdf, kid, pages);
      }
      return;
    }
    pages.push(obj.value);
  }

  function findStatementYear(text, infoTitle) {
    const blob = String(text || "") + "\n" + String(infoTitle || "");
    let m = blob.match(new RegExp("(" + MONTH_RE + ")\\s+(\\d{4})\\s+Account Statement", "i"));
    if (m) return { year: Number(m[2]), month: MONTHS[m[1].toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()] };
    m = blob.match(new RegExp("(" + MONTH_RE + ")\\s+(\\d{4})", "i"));
    if (m) return { year: Number(m[2]), month: MONTHS[m[1].toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()] };
    m = blob.match(/\b(20\d{2})\b/);
    if (m) return { year: Number(m[1]), month: "" };
    return { year: 0, month: "" };
  }

  function detectColumns(line) {
    const labels = line.items.map((it) => ({ name: it.text.trim().toLowerCase(), x: it.x }));
    const date = labels.find((l) => l.name === "date");
    const desc = labels.find((l) => l.name === "description");
    const details = labels.find((l) => l.name === "details");
    const fee = labels.find((l) => l.name === "fee");
    const amount = labels.find((l) => l.name === "amount");
    if (date && desc && amount) return { date: date.x, description: desc.x, details: details ? details.x : desc.x + 80, fee: fee ? fee.x : amount.x - 40, amount: amount.x };
    return null;
  }

  function columnFor(x, cols) {
    const entries = [
      ["date", cols.date],
      ["description", cols.description],
      ["details", cols.details],
      ["fee", cols.fee],
      ["amount", cols.amount]
    ].sort((a, b) => a[1] - b[1]);
    let chosen = entries[0][0];
    for (const [name, start] of entries) {
      if (x + 8 >= start - 14) chosen = name;
    }
    return chosen;
  }

  function parseAmountToken(text, moneyInHint) {
    const raw = String(text || "").trim();
    if (!raw) return NaN;
    const n = parseMoney(raw);
    if (!isFinite(n)) return NaN;
    if (/\+/.test(raw) || moneyInHint) return Math.abs(n);
    if (/-/.test(raw)) return -Math.abs(n);
    return -Math.abs(n);
  }

  function txFromColumns(line, cols, year, filename, savings) {
    const buckets = { date: [], description: [], details: [], fee: [], amount: [] };
    for (const item of line.items) buckets[columnFor(item.x, cols)].push(item.text);
    const dateText = buckets.date.join(" ").trim();
    const date = normDate(dateText, year);
    if (!date) return null;
    const amountText = buckets.amount.join(" ").trim();
    const amount = parseAmountToken(amountText, /^\+/.test(amountText));
    if (!isFinite(amount)) return null;
    const payee = buckets.description.join(" ").replace(/\s+/g, " ").trim() || "Cash App";
    const memo = buckets.details.join(" ").replace(/\s+/g, " ").trim();
    const fee = parseFee(buckets.fee.join(" "));
    const tx = {
      date,
      payee,
      memo,
      amount,
      fee,
      type: memo,
      source: filename || "Cash App PDF",
      account: savings ? "Cash App Savings" : "Cash App",
      savings: !!savings
    };
    tx.internal = isInternalCashAppMove(tx);
    return tx;
  }

  function txFromLineText(text, year, filename, savings) {
    const m = String(text || "").match(new RegExp("^(" + MONTH_RE + ")\\s+(\\d{1,2})\\s+(.+)$", "i"));
    if (!m) return null;
    const date = normDate(m[1] + " " + m[2], year);
    if (!date) return null;
    const rest = m[3];
    const money = [...rest.matchAll(/([+-]?\s*\$?\s*[0-9,]+\.\d{2})/g)];
    if (money.length < 1) return null;
    const amountRaw = money[money.length - 1][1];
    const feeRaw = money.length > 1 ? money[money.length - 2][1] : "0";
    const amount = parseAmountToken(amountRaw, /\+/.test(amountRaw));
    if (!isFinite(amount)) return null;
    let head = rest.slice(0, money.length > 1 ? money[money.length - 2].index : money[money.length - 1].index).trim();
    const detailMatch = head.match(/^(.*?)(Standard transfer|Cash App payment|Cash App Card|Stock buy|Stock sale|Bitcoin sale|Bitcoin buy|Instant transfer|Transfer|Loan repayment.*|Loan drawdown.*)$/i);
    const payee = (detailMatch ? detailMatch[1] : head).trim() || "Cash App";
    const memo = detailMatch ? detailMatch[2].trim() : "";
    const tx = {
      date,
      payee,
      memo,
      amount,
      fee: parseFee(feeRaw),
      type: memo,
      source: filename || "Cash App PDF",
      account: savings ? "Cash App Savings" : "Cash App",
      savings: !!savings
    };
    tx.internal = isInternalCashAppMove(tx);
    return tx;
  }

  async function parseCashAppPdf(arrayBuffer, filename) {
    const bytes = asBytes(arrayBuffer);
    if (latin1(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Not a PDF file");
    const pdf = await loadPdfObjects(bytes);
    let root = pdf.trailer && dictGet(pdf.trailer, "Root");
    if (!root) {
      const catalog = Object.values(pdf.objects).find((o) => o.value && o.value.type === "dict" && dictGet(o.value, "Type") && dictGet(o.value, "Type").name === "Catalog");
      if (catalog) root = { type: "ref", id: catalog.id };
    }
    const catalog = root ? await pdf.resolve(root) : null;
    const pagesRef = catalog && dictGet(catalog.value, "Pages");
    const pages = [];
    if (pagesRef) await walkPages(pdf, pagesRef, pages);
    if (!pages.length) {
      for (const obj of Object.values(pdf.objects)) {
        if (obj.value && obj.value.type === "dict" && dictGet(obj.value, "Type") && dictGet(obj.value, "Type").name === "Page") pages.push(obj.value);
      }
    }

    let infoTitle = "";
    const infoRef = pdf.trailer && dictGet(pdf.trailer, "Info");
    if (infoRef) {
      const info = await pdf.resolve(infoRef);
      const title = info && dictGet(info.value, "Title");
      if (title && title.bytes) infoTitle = title.bytes[0] === 0xfe && title.bytes[1] === 0xff ? utf16Be(title.bytes.slice(2)) : latin1(title.bytes);
    }

    const allLines = [];
    for (const page of pages) {
      let resources = dictGet(page, "Resources");
      if (resources && resources.type === "ref") resources = ((await pdf.resolve(resources)) || {}).value;
      const fonts = await pageFonts(pdf, resources);
      const content = await pageContentBytes(pdf, page);
      const lines = groupLines(extractItems(content, fonts));
      allLines.push(...lines);
    }

    const fullText = allLines.map((l) => l.text).join("\n") + "\n" + infoTitle;
    const stamp = findStatementYear(fullText, infoTitle);
    if (!stamp.year) throw new Error("Could not read the statement year from the PDF header");
    const savings = looksLikeSavings(filename, fullText);

    const txs = [];
    let cols = null;
    for (const line of allLines) {
      const header = detectColumns(line);
      if (header) {
        cols = header;
        continue;
      }
      const tx = cols ? txFromColumns(line, cols, stamp.year, filename, savings) : txFromLineText(line.text, stamp.year, filename, savings);
      if (tx) txs.push(tx);
      else {
        const fallback = txFromLineText(line.text, stamp.year, filename, savings);
        if (fallback) txs.push(fallback);
      }
    }
    return txs;
  }

  const api = {
    parseCashAppPdf,
    parseCashAppCsv,
    isInternalCashAppMove,
    inflatePdfStream
  };

  root.AssignedImport = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
