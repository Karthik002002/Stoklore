package com.stoklore.app;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/** Backup encryption: AES-256-GCM under a key stretched from the user's passphrase (PBKDF2-HMAC-SHA256).
 *  The key is derived once when the passphrase is set (salt kept with it), so every backup only needs a fresh
 *  IV; the salt and IV travel in the file, so the passphrase alone opens it on any phone. Pure Java (no Android),
 *  checked by test/PortfolioCheck. */
final class Seal {
    static final int ITER = 210_000;
    private static final SecureRandom RNG = new SecureRandom();

    static byte[] salt() { byte[] s = new byte[16]; RNG.nextBytes(s); return s; }

    static byte[] key(String pass, byte[] salt) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(pass.toCharArray(), salt, ITER, 256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
        finally { spec.clearPassword(); }
    }

    /** {"app":"stoklore","kind":"backup-enc","v":1,"iter":..,"salt":..,"iv":..,"data":..} around `text`. */
    static String seal(String text, byte[] key, byte[] salt) throws Exception {
        byte[] iv = new byte[12];
        RNG.nextBytes(iv);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        Base64.Encoder b = Base64.getEncoder(); // base64 needs no JSON escaping
        return "{\"app\":\"stoklore\",\"kind\":\"backup-enc\",\"v\":1,\"iter\":" + ITER + ",\"salt\":\"" + b.encodeToString(salt)
            + "\",\"iv\":\"" + b.encodeToString(iv) + "\",\"data\":\"" + b.encodeToString(c.doFinal(text.getBytes(StandardCharsets.UTF_8))) + "\"}";
    }

    /** A top-level field of the sealed JSON: a number (re given) or a base64 string. */
    private static String field(String json, String k, String re) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"" + k + "\"\\s*:\\s*" + (re == null ? "\"([A-Za-z0-9+/=]*)\"" : "(" + re + ")")).matcher(json);
        if (!m.find()) throw new IllegalArgumentException("no " + k);
        return m.group(1);
    }

    static boolean sealed(String text) { return text != null && text.contains("\"kind\":\"backup-enc\""); }

    /** The backup inside a sealed file, or null when the passphrase is wrong or the file was changed. */
    static String open(String sealed, String pass) {
        try {
            Base64.Decoder b = Base64.getDecoder();
            int iter = Integer.parseInt(field(sealed, "iter", "\\d{1,8}"));
            if (iter < 10_000 || iter > 5_000_000) return null;
            PBEKeySpec spec = new PBEKeySpec(pass.toCharArray(), b.decode(field(sealed, "salt", null)), iter, 256);
            byte[] key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            spec.clearPassword();
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, b.decode(field(sealed, "iv", null))));
            return new String(c.doFinal(b.decode(field(sealed, "data", null))), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }
}
