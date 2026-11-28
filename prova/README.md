# Averau — prova virtuale

Pagina: **averaubrand.com/prova/** (noindex, come le anteprime). Con `?colore=ocra` (o `pece`, `aria`, `marne`) parte già con quel colore: utile per i link dalle schede della collezione.

Il cliente accende la fotocamera (o carica una foto) e vede gli occhiali Averau sul proprio viso. Può cambiare colore, scattare una foto, condividerla o mandarla su Instagram.

## Grandezza reale

Gli occhiali **non si adattano al viso**: restano sempre di 142 mm di larghezza, come il modello vero.

Per mostrarli alla misura giusta bisogna sapere quanto è grande il viso inquadrato, e si usa l'**iride**: il suo diametro è quasi uguale in tutti gli adulti (11,7 mm). Nel primo secondo la pagina chiede di guardare dritto nella fotocamera, misura l'iride su circa 24 fotogrammi e fissa la scala. Un viso piccolo vede occhiali che "sbordano", un viso grande li vede stretti, come davanti allo specchio del negozio.

Margine: circa ±5% (l'iride varia un po' da persona a persona). Se in 6 secondi non c'è un momento frontale, si usa il volto medio e compare un avviso. Se esce un viso e ne entra un altro, la misura si rifà da capo.

## Realismo

- Stesso modello Blender del sito (`models/averau.glb`), stesse texture e stessi materiali (acetato lucidato con velo, lenti in vetro scuro sfumato), stesso studio HDR per i riflessi.
- **Ombre sul viso**: l'occhiale proietta la sua ombra su zigomi e naso, più un alone morbido attorno alla montatura.
- **Aste che spariscono** dietro il viso, la testa e le orecchie (una "maschera" invisibile a forma di volto). Le aste si aprono o si chiudono di qualche grado per appoggiare sopra le orecchie.
- **Luce dell'ambiente**: ogni quarto di secondo la pagina misura luminosità e colore della stanza e da quale lato arriva la luce (la guancia più chiara). L'occhiale si adegua, e in una stanza buia non "brilla" più del viso.
- Resa alla stessa risoluzione della fotocamera: l'occhiale ha la stessa nitidezza della pelle, non sembra un adesivo.
- Movimento stabilizzato (filtro One Euro): niente tremolio, ma nessun ritardo quando si gira la testa.

## Privacy

Il riconoscimento del viso avviene **sul telefono** (MediaPipe di Google, eseguito nel browser): nessuna immagine esce dal dispositivo e nulla viene salvato, a meno che sia il cliente a salvare o condividere la foto.

Unica richiesta esterna: il modello di MediaPipe (`face_landmarker.task`, 3,6 MB) oggi si scarica dal server di Google. Per non dipendere da Google:

1. scaricare il file da https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task
2. metterlo in `prova/models/face_landmarker.task`

La pagina usa automaticamente la copia sul sito, se c'è.

## Cosa si può regolare

Tutto in `js/tryon.js`, oggetto `CONFIG`:

| Cosa | Valore |
|---|---|
| Altezza dell'occhiale sul viso | `pupilYmm` (mm: più alto = occhiale più in basso) |
| Distanza dagli occhi | `vertexCM` |
| Inclinazione del frontale | `tiltDeg` |
| Appoggio delle aste sull'orecchio | `earY`, `earZ`, `headHalfW` |
| Diametro medio dell'iride | `irisMM` |

Colori e lenti: oggetto `COLORWAYS` in `js/tryon.js`, con gli stessi valori di `js/glasses.js` del sito.

## File

- `js/tryon.js` — il motore: riconoscimento, misura, resa 3D.
- `js/app.js` — l'interfaccia: introduzione, prova, foto.
- `js/face-geometry.js` — volto medio di MediaPipe (468 punti), usato come maschera invisibile.
- `vendor/three.tryon.min.js` — three.js r186 (MIT), con i pezzi che servono alla prova.
- `vendor/mediapipe/` — MediaPipe Tasks Vision 1.2.3 (Apache 2.0).
- `models/` — copia del modello e dello studio dell'anteprima 3: la cartella funziona da sola anche se le anteprime si spostano.

## Requisiti

Serve HTTPS (su GitHub Pages: Settings → Pages → Enforce HTTPS) e un browser recente: Safari su iPhone da iOS 16, Chrome su Android. Il primo avvio scarica circa 10 MB (motore di riconoscimento, modello del viso, occhiale 3D); poi resta in cache.
