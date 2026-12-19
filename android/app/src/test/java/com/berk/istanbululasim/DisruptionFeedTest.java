package com.berk.istanbululasim;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONException;
import org.junit.Test;

public class DisruptionFeedTest {
    private static final String METRO = "{\"Success\":true,\"Data\":["
        + "{\"LineName\":\"M4\",\"IsActive\":true,\"Description\":\"Teknik ARIZA nedeniyle seferler gecikmeli yapılmaktadır.\"},"
        + "{\"LineName\":\"M2\",\"IsActive\":true,\"Description\":\"Yılbaşı gecesi seferler uzatıldı.\"},"
        + "{\"LineName\":\"M5\",\"IsActive\":false,\"Description\":\"Arıza giderildi.\"},"
        + "{\"LineName\":\"M7\",\"IsActive\":true,\"Description\":null}]}";

    @Test
    public void onlyActiveDisruptionsAreKept() throws JSONException {
        List<DisruptionFeed.Item> items = DisruptionFeed.metro(METRO);
        assertEquals(1, items.size());
        assertEquals("M4", items.get(0).line());
    }

    @Test
    public void iettSoapIsUnescaped() throws JSONException {
        List<DisruptionFeed.Item> items = DisruptionFeed.iett("<x><GetDuyurular_jsonResult>[{&quot;HATKODU&quot;:&quot;14ce&quot;,"
            + "&quot;MESAJ&quot;:&quot;18:00 SEFERİ İPTAL EDİLMİŞTİR &amp; bilginize&quot;},null]</GetDuyurular_jsonResult></x>");
        assertEquals("14CE", items.get(0).line());
        assertEquals("18:00 SEFERİ İPTAL EDİLMİŞTİR & bilginize", items.get(0).message());
        assertThrows(JSONException.class, () -> DisruptionFeed.iett("<html>bakım</html>"));
    }

    @Test
    public void newFavouriteIsSilentThenEachAnnouncementOnce() throws JSONException {
        Set<String> seen = new HashSet<>();
        Set<String> known = new HashSet<>();
        List<DisruptionFeed.Item> items = DisruptionFeed.metro(METRO);
        assertTrue(DisruptionFeed.fresh(items, Set.of("M4"), known, seen).isEmpty());
        known.add("M4");
        assertTrue(DisruptionFeed.fresh(items, Set.of("M4"), known, seen).isEmpty());
        List<DisruptionFeed.Item> later = List.of(new DisruptionFeed.Item("M4", "Seferler durdurulmuştur."));
        assertEquals(1, DisruptionFeed.fresh(later, Set.of("M4"), known, seen).size());
        assertTrue(DisruptionFeed.fresh(later, Set.of("M4"), known, seen).isEmpty());
        assertTrue(DisruptionFeed.fresh(later, Set.of("M2"), Set.of("M2"), new HashSet<>()).isEmpty());
    }

    @Test
    public void ordinaryNewsIsNotDisruption() {
        assertTrue(DisruptionFeed.isDisruption("Güzergâh değişikliği yapılmıştır"));
        assertFalse(DisruptionFeed.isDisruption("Yeni durağımız hizmete açılmıştır"));
    }
}
