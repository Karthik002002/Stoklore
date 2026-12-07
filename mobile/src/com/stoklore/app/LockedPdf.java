package com.stoklore.app;

import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** A text PDF that needs a password to open: AES-256, the PDF 2.0 standard handler (ISO 32000-2, revision 6), which every
 *  current reader opens. Plain Java, so the desktop check covers it. Every stream is encrypted; the file has no other text. */
final class LockedPdf {
    /** Draws text the PDF's built-in fonts can't (Hindi, Tamil...) as a picture `width` points wide. */
    interface Raster { Image draw(String text, float size, boolean bold, float width) throws Exception; }

    static final class Image {
        final byte[] jpeg; final int pxW, pxH; final float w, h;
        Image(byte[] jpeg, int pxW, int pxH, float w, float h) { this.jpeg = jpeg; this.pxW = pxW; this.pxH = pxH; this.w = w; this.h = h; }
    }

    private static final Charset WIN = Charset.forName("windows-1252");
    private static final float W = 595, H = 842, M = 48;
    private static final SecureRandom RND = new SecureRandom();
    /** Helvetica's widths for characters 32-126, in 1/1000 of the size. */
    private static final int[] WIDTHS = { 278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
        1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
        333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584 };

    private LockedPdf() {}

    /** lines: { style, text } - h1, h2, b (bold), p, s (small). */
    static byte[] make(List<String[]> lines, String pass, Raster raster) throws Exception {
        Pages pg = new Pages();
        pg.open();
        for (String[] l : lines) {
            String st = l[0], text = l[1].replace("₹", "Rs ").replace('\n', ' ').trim();
            float size = st.equals("h1") ? 20 : st.equals("h2") ? 14 : st.equals("s") ? 9 : 11, lead = size * 1.4f;
            boolean bold = !st.equals("p") && !st.equals("s");
            if (st.equals("h2")) { if (H - M - pg.y > 0) pg.y -= 14; if (pg.y < M + 70) pg.open(); } else if (st.equals("b")) { pg.y -= 6; if (pg.y < M + 40) pg.open(); }
            if (text.isEmpty()) continue;
            if (!WIN.newEncoder().canEncode(text) && raster != null) {
                Image im = raster.draw(text, size, bold, W - 2 * M);
                float k = Math.min(1, (H - 2 * M) / im.h);
                if (pg.y - im.h * k < M) pg.open();
                pg.y -= im.h * k;
                pg.image(im, k);
                continue;
            }
            for (String row : wrap(text, size, bold)) {
                if (pg.y - lead < M) pg.open();
                pg.y -= lead;
                pg.put("BT /" + (bold ? "F2 " : "F1 ") + n(size) + " Tf " + n(M) + " " + n(pg.y + size * .3f) + " Td (");
                for (byte b : row.getBytes(WIN)) { if (b == '(' || b == ')' || b == '\\') pg.body.write('\\'); pg.body.write(b); }
                pg.put(") Tj ET\n");
            }
        }
        return pg.build(pass);
    }

    private static String n(float v) { return String.format(Locale.US, "%.2f", v); }

    private static float width(String s, float size, boolean bold) {
        float w = 0;
        for (int i = 0; i < s.length(); i++) { char c = s.charAt(i); w += c >= 32 && c <= 126 ? WIDTHS[c - 32] : c == 8230 || c == 8212 ? 1000 : 667; }
        return w * size / 1000 * (bold ? 1.12f : 1);
    }

    /** Lines that fit the page; a word longer than one is cut. */
    static List<String> wrap(String text, float size, boolean bold) {
        List<String> out = new ArrayList<>();
        String row = "";
        for (String word : text.split("\\s+")) {
            String next = row.isEmpty() ? word : row + " " + word;
            if (width(next, size, bold) <= W - 2 * M) { row = next; continue; }
            if (!row.isEmpty()) out.add(row);
            row = word;
            while (width(row, size, bold) > W - 2 * M) {
                int k = row.length() - 1;
                while (k > 1 && width(row.substring(0, k), size, bold) > W - 2 * M) k--;
                out.add(row.substring(0, k)); row = row.substring(k);
            }
        }
        if (!row.isEmpty()) out.add(row);
        return out;
    }

    /** The pages being filled, then the file around them. */
    private static final class Pages {
        final List<ByteArrayOutputStream> bodies = new ArrayList<>();
        final List<List<Image>> images = new ArrayList<>();
        ByteArrayOutputStream body;
        float y;

        void open() { body = new ByteArrayOutputStream(); bodies.add(body); images.add(new ArrayList<Image>()); y = H - M; }
        void put(String s) { byte[] b = s.getBytes(StandardCharsets.US_ASCII); body.write(b, 0, b.length); }
        void image(Image im, float k) {
            List<Image> l = images.get(images.size() - 1);
            l.add(im);
            put("q " + n(im.w * k) + " 0 0 " + n(im.h * k) + " " + n(M) + " " + n(y) + " cm /I" + l.size() + " Do Q\n");
        }

        byte[] build(String pass) throws Exception {
            byte[] key = random(32);
            List<byte[]> objs = new ArrayList<>(); // object i + 1
            StringBuilder kids = new StringBuilder();
            objs.add(null); objs.add(null); // catalog and page tree: once the pages are numbered
            objs.add(ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"));
            objs.add(ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"));
            for (int i = 0; i < bodies.size(); i++) {
                StringBuilder xo = new StringBuilder();
                List<Image> l = images.get(i);
                for (int j = 0; j < l.size(); j++) {
                    Image im = l.get(j);
                    objs.add(stream("/Type /XObject /Subtype /Image /Width " + im.pxW + " /Height " + im.pxH + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", im.jpeg, key));
                    xo.append(" /I").append(j + 1).append(' ').append(objs.size()).append(" 0 R");
                }
                objs.add(stream("", bodies.get(i).toByteArray(), key));
                int content = objs.size();
                objs.add(ascii("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject <<" + xo + " >> >> /Contents " + content + " 0 R >>"));
                kids.append(objs.size()).append(" 0 R ");
            }
            objs.set(0, ascii("<< /Type /Catalog /Pages 2 0 R /Extensions << /ADBE << /BaseVersion /1.7 /ExtensionLevel 8 >> >> >>"));
            objs.set(1, ascii("<< /Type /Pages /Kids [" + kids + "] /Count " + bodies.size() + " >>"));
            objs.add(ascii(encryptDict(key, pass)));

            ByteArrayOutputStream f = new ByteArrayOutputStream();
            f.write(ascii("%PDF-1.7\n%")); f.write(new byte[] { (byte) 0xe2, (byte) 0xe3, (byte) 0xcf, (byte) 0xd3, '\n' });
            StringBuilder xref = new StringBuilder("xref\n0 " + (objs.size() + 1) + "\n0000000000 65535 f \n");
            for (int i = 0; i < objs.size(); i++) {
                xref.append(String.format(Locale.US, "%010d 00000 n \n", f.size()));
                f.write(ascii((i + 1) + " 0 obj\n")); f.write(objs.get(i)); f.write(ascii("\nendobj\n"));
            }
            int at = f.size();
            String id = hex(random(16));
            f.write(ascii(xref + "trailer\n<< /Size " + (objs.size() + 1) + " /Root 1 0 R /Encrypt " + objs.size() + " 0 R /ID [<" + id + "> <" + id + ">] >>\nstartxref\n" + at + "\n%%EOF\n"));
            return f.toByteArray();
        }
    }

    private static byte[] stream(String dict, byte[] data, byte[] key) throws Exception {
        byte[] iv = random(16);
        Cipher c = Cipher.getInstance("AES/CBC/PKCS5Padding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
        byte[] enc = join(iv, c.doFinal(data));
        return join(ascii("<< " + dict + " /Length " + enc.length + " >>\nstream\n"), enc, ascii("\nendstream"));
    }

    /** The file key, wrapped under the password (U, UE) and under a random owner password nobody has (O, OE). */
    private static String encryptDict(byte[] key, String pass) throws Exception {
        byte[] user = pass.getBytes(StandardCharsets.UTF_8), owner = random(32), none = new byte[0];
        byte[] us = random(8), uk = random(8), os = random(8), ok = random(8);
        byte[] u = join(hash(user, us, none), us, uk), ue = cbc(hash(user, uk, none), new byte[16], key);
        byte[] o = join(hash(owner, os, u), os, ok), oe = cbc(hash(owner, ok, u), new byte[16], key);
        byte[] perms = join(new byte[] { -4, -1, -1, -1, -1, -1, -1, -1, 'T', 'a', 'd', 'b' }, random(4));
        Cipher e = Cipher.getInstance("AES/ECB/NoPadding"); // one block, as the standard has it
        e.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"));
        return "<< /Filter /Standard /V 5 /R 6 /Length 256 /P -4 /EncryptMetadata true /CF << /StdCF << /Type /CryptFilter /CFM /AESV3 /AuthEvent /DocOpen /Length 32 >> >> /StmF /StdCF /StrF /StdCF"
            + " /U <" + hex(u) + "> /UE <" + hex(ue) + "> /O <" + hex(o) + "> /OE <" + hex(oe) + "> /Perms <" + hex(e.doFinal(perms)) + "> >>";
    }

    /** ISO 32000-2, algorithm 2.B: slow on purpose, so passwords take longer to guess. */
    static byte[] hash(byte[] pass, byte[] salt, byte[] u) throws Exception {
        byte[] k = MessageDigest.getInstance("SHA-256").digest(join(pass, salt, u)), e = null;
        for (int i = 0; i < 64 || (e[e.length - 1] & 0xff) > i - 32; i++) {
            byte[] one = join(pass, k, u), k1 = new byte[one.length * 64];
            for (int j = 0; j < 64; j++) System.arraycopy(one, 0, k1, j * one.length, one.length);
            e = cbc(java.util.Arrays.copyOf(k, 16), java.util.Arrays.copyOfRange(k, 16, 32), k1);
            int sum = 0;
            for (int j = 0; j < 16; j++) sum += e[j] & 0xff;
            k = MessageDigest.getInstance(sum % 3 == 0 ? "SHA-256" : sum % 3 == 1 ? "SHA-384" : "SHA-512").digest(e);
        }
        return java.util.Arrays.copyOf(k, 32);
    }

    private static byte[] cbc(byte[] key, byte[] iv, byte[] data) throws Exception {
        Cipher c = Cipher.getInstance("AES/CBC/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
        return c.doFinal(data);
    }

    private static byte[] random(int n) { byte[] b = new byte[n]; RND.nextBytes(b); return b; }
    private static byte[] ascii(String s) { return s.getBytes(StandardCharsets.US_ASCII); }
    private static byte[] join(byte[]... all) { ByteArrayOutputStream o = new ByteArrayOutputStream(); for (byte[] b : all) o.write(b, 0, b.length); return o.toByteArray(); }
    private static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }
}
