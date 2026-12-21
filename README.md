# OpenInvoice

[![Tests](https://github.com/jnandritsilavo/openinvoice/actions/workflows/tests.yml/badge.svg)](https://github.com/jnandritsilavo/openinvoice/actions/workflows/tests.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-green.svg)](LICENSE)

**Vos factures émises et reçues, au même endroit.**
Créez et imprimez les factures que vous envoyez à vos clients, enregistrez celles que vous recevez
(électricité, internet, loyer, fournisseurs), et voyez d'un coup d'œil ce qu'on vous doit et ce que vous devez payer.

*English version below.*

Tout se passe dans le navigateur, sur ordinateur comme sur téléphone :
**rien n'est envoyé sur Internet**, et la page marche hors ligne.

![Exemple de facture imprimée](docs/facture.png)

## Ce que fait l'outil

**Factures à envoyer (émises)**

- Numéro automatique (`FAC-2026-001`, `FAC-2026-002`… qui repart à 001 chaque année), modèle réglable.
- Lignes avec quantité, prix, remise et TVA (20 % ou 0 % si vous n'êtes pas assujetti, ou un autre taux).
- Montant en toutes lettres en français et en malagasy : « Arrêtée la présente facture à la somme de… ».
- Votre logo, vos coordonnées, NIF, STAT et moyens de paiement (MVola, Orange Money, virement…) imprimés sur la facture.
- **Imprimer ou enregistrer en PDF** avec le bouton du navigateur, au format A4.
- Message de **relance** poli tout prêt, à copier dans WhatsApp, un SMS ou un e-mail.
- Dupliquer une facture pour la refaire le mois suivant.

**Factures reçues (à payer)**

- Fournisseur, catégorie (électricité et eau, internet, loyer…), échéance, montant TTC.
- **Photo ou PDF de la facture** gardé avec elle, sur l'appareil.

**Pour les deux**

- Paiements complets ou en plusieurs fois, avec le moyen et la référence (n° de transaction MVola, de chèque…).
- Statuts : brouillon, à régler, payée en partie, réglée, en retard, annulée.
- **Tableau de bord** : à encaisser, à payer, en retard, échéances des 7 prochains jours, totaux par mois.
- Recherche et filtres (sorte, statut, année).
- Ariary par défaut, et aussi euros et dollars (les totaux restent séparés par devise).
- Export **CSV pour Excel** (séparateur `;`, virgule décimale) et **sauvegarde** complète en un fichier, avec les pièces jointes.

## Utilisation

### En ligne

Ouvrez la page publiée sur GitHub Pages (voir « Mettre la page en ligne » ci-dessous). Sur téléphone,
le menu du navigateur propose **Ajouter à l'écran d'accueil** : l'outil s'ouvre alors comme une application,
même sans connexion.

### Sur votre ordinateur, sans connexion

Téléchargez le dépôt (**Code > Download ZIP**), décompressez-le et ouvrez `index.html` dans Chrome, Edge,
Firefox ou Safari.

### Premiers pas

1. **Mon profil** : votre nom, vos coordonnées, comment on vous paie, la TVA et le délai de paiement par défaut.
2. **Nouvelle facture à envoyer** : choisissez le client (il est proposé la fois suivante), ajoutez les lignes, enregistrez.
   Puis **Imprimer ou PDF**.
3. Quand le client paie, **Enregistrer un paiement** sur la facture (ou **Tout régler**).
4. **Enregistrer une facture reçue** pour chaque facture à payer, avec sa photo.

## Où sont vos données ?

Dans le navigateur de l'appareil (IndexedDB), et nulle part ailleurs. Conséquences :

- une facture saisie sur le téléphone n'apparaît pas sur l'ordinateur ;
- si vous effacez les données du navigateur, ou en navigation privée, les factures disparaissent.

Allez donc de temps en temps dans **Sauvegarde > Télécharger une sauvegarde** et gardez le fichier ailleurs
(clé USB, Google Drive, e-mail à vous-même). **Restaurer une sauvegarde** sur un autre appareil y recopie
tout, pièces jointes comprises ; une facture déjà présente n'est remplacée que par une copie plus récente.

## Limites connues

- L'outil ne lit pas le texte d'une facture photographiée : le fournisseur et le montant se saisissent à la main.
- Il n'envoie pas les factures lui-même : enregistrez le PDF puis joignez-le à votre e-mail ou message.
- Pas de synchronisation entre appareils (voir ci-dessus).
- Une pièce jointe fait 10 Mo au plus.
- Le montant en lettres n'est écrit que pour l'ariary.
- C'est un outil de suivi personnel : vérifiez auprès d'un comptable les mentions obligatoires pour votre activité.

## Mettre la page en ligne (GitHub Pages)

Dans le dépôt : **Settings > Pages**, source **Deploy from a branch**, branche `main`, dossier `/ (root)`.
La page est alors disponible à l'adresse `https://<votre-compte>.github.io/openinvoice/`.
Chaque personne qui l'ouvre a ses propres factures, dans son propre navigateur.

## Bibliothèque JavaScript

Le moteur (`openinvoice.js`) ne dépend de rien et marche dans le navigateur comme dans Node.js 18 et plus.
Avec `ariary-lettres.js` à côté, il écrit aussi les montants en lettres.

```js
const OI = require('./openinvoice.js'); // ou <script src="openinvoice.js"> → window.OpenInvoice

const f = OI.nouvelleFacture('emise', { tva: 20, delai: 15 }, facturesExistantes, '2026-12-21');
f.tiers.nom = 'Rakoto SARL';
f.lignes = [{ designation: 'Site web', quantite: 1, prixUnitaire: 1500000, tva: 20 }];

OI.calculerFacture(f);            // { totalHT: 1500000, totalTVA: 300000, totalTTC: 1800000, paye: 0, reste: 1800000, … }
OI.statut(f, '2027-01-10');       // "en-retard"
OI.formaterMontant(1800000, 'MGA'); // "1 800 000 Ar"
OI.montantEnLettres(1800000, 'MGA', 'fr'); // "Un million huit cent mille ariary"
OI.prochainNumero(factures, 'FAC-{AAAA}-{NNN}', '2026-12-21'); // "FAC-2026-015"
```

Autres fonctions : `ajouterPaiement`, `retirerPaiement`, `validerFacture`, `dupliquer`, `filtrer`, `resume`
(chiffres du tableau de bord), `parMois`, `versCsv`, `texteRelance`, `creerSauvegarde`, `lireSauvegarde`,
`fusionner`, `lireNombre` (« 1 500,50 », « 1.250.000 »…), `tiersConnus`.

## Développement

```sh
npm test
```

Les tests utilisent seulement `node:test`, sans dépendance. Ils sont lancés automatiquement sur Node.js 18, 20 et 22.
`ariary-lettres.js` vient du projet [ariary-lettres](https://github.com/jnandritsilavo/ariary-lettres) (même licence).

## Licence

MIT. Voir [LICENSE](LICENSE).

---

## English

**Your invoices, sent and received, in one place.** Create and print the invoices you send to clients, record the
bills you receive (utilities, internet, rent, suppliers), and see at a glance what you are owed and what you owe.

Everything runs in the browser, on a computer or a phone. **Nothing is uploaded anywhere**, and the page works offline.

- Automatic numbering (`FAC-2026-001`…, restarting each year), line items with quantity, price, discount and VAT.
- Amount in words in French and Malagasy for ariary, your logo and payment details, print or save as an A4 PDF.
- Received bills with a photo or PDF attached, category and due date.
- Full or partial payments, statuses (draft, due, partly paid, paid, overdue, cancelled), a ready-made reminder message.
- Dashboard: receivable, payable, overdue, due within 7 days, monthly totals. Ariary, euro and US dollar.
- CSV export for Excel and a full backup file (attachments included) that can be restored on another device.

Data stays in the browser's storage on that device: download a backup from time to time.
Open `index.html` locally, or enable GitHub Pages (**Settings > Pages**, branch `main`, folder `/ (root)`).
The dependency-free engine (`openinvoice.js`) can also be used as a library. Run the tests with `npm test`. MIT licence.
