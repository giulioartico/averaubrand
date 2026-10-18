# Averau — sito one-page

Sito a pagina unica, pensato prima per smartphone. In apertura c'è un paio di occhiali in 3D che si sposta e cambia posa mentre si scorre:

1. **Home** — gli occhiali in primo piano, "more than just a pair of glasses."
2. **the Averau vision.** — la filosofia e la storia del marchio (2020 → aprile 2021), poi il video "the Averau living."
3. **the Artisan.** — la realizzazione artigianale in 5 fasi: gli occhiali passano da disegno a linee, a pezzi separati, fino al montaggio.
4. **the Collection.** — il portfolio: scorrendo le schede, l'occhiale 3D cambia colore (Avana, Pece, Ocra, Aria, Marne).

Chiude una sezione contatti ("come and try Them.") con il link ai messaggi Instagram.

Tutto è statico (HTML, CSS, JavaScript): nessun server, nessun costo, funziona su GitHub Pages.

---

## Pubblicare su averaubrand.com

Il dominio **averaubrand.com è già collegato a GitHub Pages** (il sito attuale è servito da GitHub). Per pubblicare il nuovo sito basta sostituire i file nello stesso repository.

1. Apri il repository del sito attuale su github.com.
2. **Tieni** questi file già presenti: `CNAME`, `video.mp4`, `immagine.jpg` (il nuovo sito li usa per la sezione "the Averau living." e per l'anteprima dei link).
3. Elimina il vecchio `index.html`.
4. **Add file → Upload files**: trascina dentro tutto il contenuto di questa cartella (`index.html`, `css/`, `js/`, `vendor/`, `fonts/`, `images/`, `models/`, `favicon.svg`, `poster-living.jpg`, `.nojekyll`, `CNAME`). Conferma con **Commit changes**.
5. Dopo 1–2 minuti il nuovo sito è online. In **Settings → Pages** controlla che "Custom domain" sia `averaubrand.com` e che **Enforce HTTPS** sia attivo.

> Il file `CNAME` qui dentro contiene già `averaubrand.com`. Se il vostro dominio è un altro, cambialo prima di caricare.

### Se un giorno dovessi rifare tutto da zero

- Il repository deve essere **pubblico** (con l'account gratuito GitHub Pages funziona solo sui repository pubblici).
- **Settings → Pages → Build and deployment**: Source "Deploy from a branch", branch `main`, cartella `/ (root)`.
- Nel pannello DNS del dominio:
  - 4 record **A** su `averaubrand.com` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
  - (facoltativi) 4 record **AAAA** → `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
  - 1 record **CNAME** su `www` → `<tuo-utente>.github.io`
- In **Settings → Pages** scrivi `averaubrand.com` in "Custom domain" e poi attiva **Enforce HTTPS** (può comparire fino a 24 ore dopo).

### Limiti da sapere

GitHub Pages è gratuito ma **non è pensato per un negozio online** (carrello e pagamenti). Va benissimo per un sito vetrina e portfolio come questo: per le vendite si rimanda a Instagram o a un negozio esterno.

---

## Cosa personalizzare

| Cosa | Dove |
|---|---|
| Testi di tutte le sezioni | `index.html` (ogni sezione è commentata) |
| Foto dell'artigiano | metti `images/artigiano.jpg` (verticale 4:5). Se il file manca, il riquadro non compare |
| Foto vere dei modelli | in `index.html`, sull'`<article class="card">` aggiungi `data-photo="images/avana.jpg"`. Senza foto la scheda mostra il render 3D generato in automatico |
| Colori degli occhiali 3D e delle lenti | `js/glasses.js`, oggetto `COLORWAYS` (Avana usa la texture del modello, le altre un colore pieno) |
| Pose degli occhiali per ogni sezione | `js/main.js`, funzione `measure()` (valori `rotX`, `rotY`, `explode`, `fold`, `zoom`) |
| Palette e caratteri del sito | `css/style.css`, inizio file (`:root`) |
| Dati legali (ragione sociale, P. IVA) | `index.html`, nel footer: sono obbligatori per un sito aziendale in Italia |

### Il modello 3D

Gli occhiali sono il vostro modello Blender `occhiali_dark_havana.blend`, convertito in `models/averau.glb` (circa 680 KB):

- il tartarugato procedurale di Blender è stato "cotto" in texture, perché il browser non legge i materiali procedurali;
- frontale, aste e lenti sono pezzi separati (`frame`, `temple_l`, `temple_r`, `lens_l`, `lens_r`) e le aste ruotano sulla cerniera: così funzionano l'esploso e la chiusura delle aste;
- la variante Ocra usa le texture in `models/textures/`, cotte dallo stesso materiale con colori miele.

Se modificate il modello in Blender, rigenerate il file con lo script incluso (serve Blender 4.2 o successivo):

```
blender --background --python-exit-code 1 -P models/convert-blend.py -- percorso/occhiali.blend cartella-di-uscita
```

poi copiate `averau.glb` in `models/` e le `ocra_*.png` in `models/textures/` (in .jpg, con i nomi `ocra_frame`, `ocra_temple_l`, `ocra_temple_r`).

Se il file .glb non si carica, il sito usa automaticamente un modello di riserva costruito in codice (`js/glasses.js`).

---

## Provarlo sul computer

I moduli JavaScript non si aprono con il doppio clic su `index.html`. Dalla cartella del sito:

```
python3 -m http.server 8000
```

poi apri `http://localhost:8000`.

---

## Note tecniche

- Il 3D usa [three.js](https://threejs.org) r186, incluso in `vendor/` (licenza MIT): nessuna richiesta a server esterni.
- I caratteri (Cormorant Garamond e Jost, licenza OFL) sono in `fonts/`, non caricati da Google: nessun dato dei visitatori passa a terzi e non serve un banner cookie finché non aggiungete strumenti di statistica o pixel pubblicitari.
- Se il telefono non supporta il 3D compare un disegno statico degli occhiali; con "riduci movimento" attivo nel sistema, le animazioni automatiche si fermano.
- Il colore della barra del browser su Android segue la sezione in cui ci si trova.
