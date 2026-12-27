# Vocabulaire

App web personnelle (iPhone, hors ligne) pour réviser un paquet Anki anglais-français. Aucune carte n'est incluse : le `.apkg` s'importe depuis l'app et reste sur l'appareil.

- Lancer en local : `python3 -m http.server` puis http://localhost:8000
- Tests : `npm test`
- Publier une mise à jour : changer `VERSION` dans `sw.js`, sinon l'iPhone garde l'ancienne version.

Licences : ts-fsrs et sql.js (MIT, voir `vendor/`) ; `data/freq.json` est dérivé de [wordfreq](https://github.com/rspeer/wordfreq) (CC BY-SA 4.0).
