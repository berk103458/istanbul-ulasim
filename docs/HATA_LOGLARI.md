# Sahadaki JS hataları

`/api/err` her bildirimi D1'deki `client_errors` tablosuna yazar (`istanbul-ulasim-db`).
Cloudflare Pages, Functions loglarını saklamaz; canlı akış yalnız anlık izleme içindir.

Sınırlar (hesap tablolarıyla ortak D1 kotasını korumak için): günde en çok 200 farklı hata,
hata başına sayaç en çok 100, kayıtlar en çok 30 gün tutulur.

Silme: `istanbul-ulasim-temizlik` Worker'ı her gün 03:15 UTC'de çalışır (`cron/hataTemizlik.js`);
her yeni bildirim de aynı silmeyi yapar. D1 Time Travel silinen kaydı plana göre 7 ya da 30 gün daha
geri yükleyebilir.

Maskeleme: `shared/scrub.js`, hem istemcide hem sunucuda. Sorgu dizesi, e-posta, adres sözcüklü
metin ve en az iki ondalıklı sayılar atılır. Anahtar sözcüksüz serbest metin yakalanamaz.

## Okuma

Panel: Storage & Databases → D1 → `istanbul-ulasim-db` → Console. Son 7 günün özeti:

```sql
SELECT message, source, line, version, runtime, SUM(count) AS adet, MIN(day) AS ilk, MAX(day) AS son
FROM client_errors
WHERE day >= date('now', '-7 days')
GROUP BY message, source, line, version, runtime
ORDER BY adet DESC
LIMIT 50;
```

Terminalden (`wrangler login` gerekir):

```sh
npx wrangler@4.168.0 d1 execute istanbul-ulasim-db --remote --command "SELECT day, count, version, runtime, message, source, line FROM client_errors ORDER BY day DESC, count DESC LIMIT 50"
```

## İlk kurulum (yayından önce, bir kez)

```sh
npx wrangler@4.168.0 d1 execute istanbul-ulasim-db --remote --file=migrations/0002_client_errors.sql
```

Ardından temizlik Worker'ı (Pages yayını bunu **yayınlamaz**):

```sh
npx wrangler@4.168.0 deploy -c wrangler.cron.jsonc
```

Doğrulama: panel → Workers & Pages → `istanbul-ulasim-temizlik` → Settings → Triggers (cron görünmeli),
ertesi gün Logs'ta başarılı koşu. `cron/` ya da `purgeClientErrors` değişirse komut yeniden çalıştırılır.

Tablo yoksa uç yine 204 döner, hata yalnız canlı akışta görünür (`client_error_store`).
