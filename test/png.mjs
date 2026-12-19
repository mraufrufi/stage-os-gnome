// A small PNG (w x h, one colour) for the tests: real bytes GNOME and the Stage take as a picture.
import {deflateSync} from 'node:zlib';

const crc = b => {
    let c, n = -1;
    for (const x of b) {
        c = (n ^ x) & 0xff;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        n = (n >>> 8) ^ c;
    }
    return (n ^ -1) >>> 0;
};
const chunk = (type, data) => {
    const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    c.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, c]);
};

export function png(w = 4, h = 4, rgb = [200, 80, 30]) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    const row = Buffer.from([0, ...Array.from({length: w}, () => rgb).flat()]);
    const raw = Buffer.concat(Array.from({length: h}, () => row));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0))]);
}
