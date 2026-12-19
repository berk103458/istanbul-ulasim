package com.berk.istanbululasim;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Metro İstanbul ve İETT duyurularından izlenen hatların aksamaları (src/engines/disruptionEngine.js sınıflaması). */
final class DisruptionFeed {
    record Item(String line, String message) {
        /** Güncelleme saati değişse de aynı duyuru bir kez bildirilir. */
        String key() {
            return line + "|" + Integer.toHexString(plain(message).hashCode());
        }
    }

    private static final Locale TR = Locale.forLanguageTag("tr");
    private static final Pattern DISRUPTION = Pattern.compile(
        "iptal|yapilama|gerceklestirileme|guzergah (dis|degis)|alternatif guzergah|ugramayacak|kapali|ariza|kesinti|durdurul|mekik|gecik|aksama");

    private DisruptionFeed() {}

    static String plain(String text) {
        return Normalizer.normalize(text.toLowerCase(TR), Normalizer.Form.NFD).replaceAll("\\p{M}", "").replace('ı', 'i')
            .replaceAll("\\s+", " ").trim();
    }

    static boolean isDisruption(String message) {
        return DISRUPTION.matcher(plain(message)).find();
    }

    static List<Item> metro(String body) throws JSONException {
        List<Item> out = new ArrayList<>();
        JSONArray rows = new JSONObject(body).optJSONArray("Data");
        for (int i = 0; rows != null && i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            if (row.optBoolean("IsActive")) add(out, row.optString("LineName"), row.isNull("Description") ? "" : row.optString("Description"));
        }
        return out;
    }

    /** GetDuyurular_json SOAP yanıtı: sonuç öğesinin içinde JSON dizisi. */
    static List<Item> iett(String soap) throws JSONException {
        int start = soap.indexOf("<GetDuyurular_jsonResult>");
        int end = soap.indexOf("</GetDuyurular_jsonResult>");
        if (start < 0 || end < start) throw new JSONException("Unexpected announcement response");
        String json = soap.substring(start + "<GetDuyurular_jsonResult>".length(), end).replace("&quot;", "\"").replace("&apos;", "'")
            .replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");
        List<Item> out = new ArrayList<>();
        JSONArray rows = new JSONArray(json);
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row != null) add(out, row.optString("HATKODU"), row.optString("MESAJ"));
        }
        return out;
    }

    private static void add(List<Item> out, String line, String message) {
        String code = line.trim().toUpperCase(TR);
        String text = message.trim().replaceAll("\\s+", " ");
        if (!code.isEmpty() && !text.isEmpty() && isDisruption(text)) out.add(new Item(code, text));
    }

    /**
     * Bildirilecek yeni aksamalar. Yeni izlenen hattın o an duran duyuruları (`known` dışındaki hat) yalnız
     * görüldü sayılır: hattı favoriye eklemek eski duyuruları yağdırmaz.
     */
    static List<Item> fresh(List<Item> items, Collection<String> watched, Set<String> known, Set<String> seen) {
        List<Item> out = new ArrayList<>();
        for (Item item : items) {
            if (!watched.contains(item.line) || !seen.add(item.key())) continue;
            if (known.contains(item.line)) out.add(item);
        }
        return out;
    }
}
