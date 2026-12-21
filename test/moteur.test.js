'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const OI = require('../openinvoice.js');

const facture = (extra) => OI.normaliserFacture(Object.assign({
  id: 'a1', type: 'emise', numero: 'FAC-2026-001', date: '2026-12-01', echeance: '2026-12-31',
  tiers: { nom: 'Rakoto SARL' }, devise: 'MGA',
  lignes: [{ designation: 'Site web', quantite: 1, prixUnitaire: 1500000, tva: 20 }]
}, extra));

test('lecture des nombres saisis', () => {
  assert.equal(OI.lireNombre('1 500'), 1500);
  assert.equal(OI.lireNombre('1\u202f250\u00a0000 Ar'), 1250000);
  assert.equal(OI.lireNombre('1 500,50'), 1500.5);
  assert.equal(OI.lireNombre('1.250.000'), 1250000);
  assert.equal(OI.lireNombre('1,250.75'), 1250.75);
  assert.equal(OI.lireNombre('1.250,75'), 1250.75);
  assert.equal(OI.lireNombre('12.5'), 12.5);
  assert.equal(OI.lireNombre('20 %'), 20);
  assert.equal(OI.lireNombre('-3'), -3);
  assert.equal(OI.lireNombre(7), 7);
  assert.ok(Number.isNaN(OI.lireNombre('')));
  assert.ok(Number.isNaN(OI.lireNombre('abc')));
  assert.ok(Number.isNaN(OI.lireNombre('1,2.3,4')));
  assert.ok(Number.isNaN(OI.lireNombre(null)));
});

test('arrondis et affichage des montants', () => {
  assert.equal(OI.arrondir(2.5, 0), 3);
  assert.equal(OI.arrondir(-2.5, 0), -3);
  assert.equal(OI.arrondir(1.005, 2), 1.01);
  assert.equal(OI.formaterMontant(1500000, 'MGA'), '1 500 000 Ar');
  assert.equal(OI.formaterMontant(1234.5, 'EUR'), '1 234,50 €');
  assert.equal(OI.formaterMontant(-99.9, 'USD'), '-99,90 $');
  assert.equal(OI.formaterMontant(0, 'MGA'), '0 Ar');
  assert.equal(OI.formaterNombre(1.5), '1,5');
  assert.equal(OI.formaterNombre(1000), '1 000');
});

test('dates', () => {
  assert.equal(OI.ajouterJours('2026-12-21', 30), '2027-01-20');
  assert.equal(OI.ajouterJours('2028-02-28', 1), '2028-02-29');
  assert.equal(OI.joursEntre('2026-12-01', '2026-12-31'), 30);
  assert.equal(OI.formaterDate('2026-12-21'), '21/12/2026');
  assert.equal(OI.formaterDateLongue('2026-12-01'), '1er décembre 2026');
  assert.equal(OI.dateValide('2026-02-30'), false);
  assert.equal(OI.dateValide('21/12/2026'), false);
  assert.equal(OI.aujourdhui(new Date(2026, 0, 5)), '2026-01-05');
});

test('calcul HT, TVA par taux, TTC et reste', () => {
  const c = OI.calculerFacture(facture({
    lignes: [
      { designation: 'Site web', quantite: 1, prixUnitaire: 1500000, tva: 20 },
      { designation: 'Hébergement', quantite: 12, prixUnitaire: 25000, remise: 10, tva: 20 },
      { designation: 'Nom de domaine (débours)', quantite: 1, prixUnitaire: 60000, tva: 0 }
    ],
    paiements: [{ date: '2026-12-05', montant: 500000, mode: 'MVola' }]
  }));
  assert.equal(c.lignes[1].montantRemise, 30000);
  assert.equal(c.lignes[1].montant, 270000);
  assert.equal(c.totalHT, 1830000);
  assert.deepEqual(c.tvaParTaux, [{ taux: 0, base: 60000, montant: 0 }, { taux: 20, base: 1770000, montant: 354000 }]);
  assert.equal(c.totalTVA, 354000);
  assert.equal(c.totalTTC, 2184000);
  assert.equal(c.paye, 500000);
  assert.equal(c.reste, 1684000);
});

test('ariary arrondi à l\'unité, euros au centime', () => {
  const mga = OI.calculerFacture(facture({ lignes: [{ designation: 'x', quantite: 3, prixUnitaire: 333.4, tva: 20 }] }));
  assert.equal(mga.totalHT, 1000);
  assert.equal(mga.totalTVA, 200);
  const eur = OI.calculerFacture(facture({ devise: 'EUR', lignes: [{ designation: 'x', quantite: 3, prixUnitaire: 0.1, tva: 5.5 }] }));
  assert.equal(eur.totalHT, 0.3);
  assert.equal(eur.totalTVA, 0.02);
  assert.equal(eur.totalTTC, 0.32);
});

test('prix TTC : la TVA est retrouvée dans le total', () => {
  const c = OI.calculerFacture(facture({
    type: 'recue', prixTTC: true,
    lignes: [{ designation: 'Facture JIRAMA', quantite: 1, prixUnitaire: 120000, tva: 20 }]
  }));
  assert.equal(c.totalTTC, 120000);
  assert.equal(c.totalTVA, 20000);
  assert.equal(c.totalHT, 100000);
  const sansTva = OI.calculerFacture(facture({ type: 'recue', prixTTC: true, lignes: [{ designation: 'Loyer', prixUnitaire: 450000 }] }));
  assert.equal(sansTva.totalTTC, 450000);
  assert.deepEqual(sansTva.tvaParTaux, []);
});

test('statuts selon les paiements et la date', () => {
  const f = facture();
  assert.equal(OI.statut(f, '2026-12-10'), 'a-regler');
  assert.equal(OI.statut(f, '2027-01-02'), 'en-retard');
  const partielle = OI.ajouterPaiement(f, { date: '2026-12-10', montant: 100000, mode: 'Espèces' });
  assert.equal(OI.statut(partielle, '2026-12-10'), 'partielle');
  assert.equal(OI.statut(partielle, '2027-01-02'), 'en-retard');
  const payee = OI.ajouterPaiement(partielle, { date: '2026-12-11', montant: 1700000 });
  assert.equal(OI.statut(payee, '2027-01-02'), 'payee');
  assert.equal(OI.statut(Object.assign({}, f, { brouillon: true })), 'brouillon');
  assert.equal(OI.statut(Object.assign({}, payee, { annulee: true })), 'annulee');
  assert.equal(OI.libelleStatut('a-regler', 'emise'), 'À encaisser');
  assert.equal(OI.libelleStatut('a-regler', 'recue'), 'À payer');
  assert.equal(OI.libelleStatut('payee', 'emise'), 'Encaissée');
  assert.equal(OI.libelleStatut('payee', 'recue'), 'Payée');
  // L'original n'est pas modifié
  assert.equal(f.paiements.length, 0);
  assert.throws(() => OI.ajouterPaiement(f, { date: '2026-12-10', montant: 0 }), RangeError);
  assert.throws(() => OI.ajouterPaiement(f, { montant: 10 }), RangeError);
  const retire = OI.retirerPaiement(payee, payee.paiements[0].id);
  assert.equal(retire.paiements.length, 1);
});

test('numérotation automatique', () => {
  const liste = [
    { type: 'emise', numero: 'FAC-2026-001' },
    { type: 'emise', numero: 'FAC-2026-009' },
    { type: 'emise', numero: 'FAC-2025-120' },
    { type: 'recue', numero: 'FAC-2026-500' },
    { type: 'emise', numero: 'FAC-2026-ABC' }
  ];
  assert.equal(OI.prochainNumero(liste, 'FAC-{AAAA}-{NNN}', '2026-12-21'), 'FAC-2026-010');
  assert.equal(OI.prochainNumero(liste, 'FAC-{AAAA}-{NNN}', '2027-01-02'), 'FAC-2027-001');
  assert.equal(OI.prochainNumero([], '{AA}{MM}-{NN}', '2026-03-04'), '2603-01');
  assert.equal(OI.prochainNumero([{ type: 'emise', numero: 'F-1234' }], 'F-{NNN}', '2026-01-01'), 'F-1235');
  assert.equal(OI.prochainNumero([], 'DEVIS', '2026-01-01'), 'DEVIS-001');
  assert.equal(OI.prochainNumero([], '', '2026-01-01'), 'FAC-2026-001');
});

test('nouvelle facture, duplication', () => {
  const profil = { devise: 'MGA', tva: 20, delai: 15, mentions: 'Paiement par MVola.' };
  const f = OI.nouvelleFacture('emise', profil, [{ type: 'emise', numero: 'FAC-2026-004' }], '2026-12-21');
  assert.equal(f.numero, 'FAC-2026-005');
  assert.equal(f.echeance, '2027-01-05');
  assert.equal(f.lignes[0].tva, 20);
  assert.equal(f.conditions, 'Paiement par MVola.');
  const r = OI.nouvelleFacture('recue', profil, [], '2026-12-21');
  assert.equal(r.type, 'recue');
  assert.equal(r.numero, '');
  assert.equal(r.prixTTC, true);
  assert.equal(r.lignes[0].tva, 0);

  const payee = OI.ajouterPaiement(facture(), { date: '2026-12-05', montant: 10 });
  const copie = OI.dupliquer(payee, profil, [payee], '2027-02-01');
  assert.notEqual(copie.id, payee.id);
  assert.equal(copie.numero, 'FAC-2027-001');
  assert.equal(copie.date, '2027-02-01');
  assert.equal(copie.echeance, '2027-03-03');
  assert.equal(copie.paiements.length, 0);
  assert.equal(copie.lignes[0].designation, 'Site web');
});

test('contrôle avant enregistrement', () => {
  assert.deepEqual(OI.validerFacture(facture()), []);
  const erreurs = OI.validerFacture({
    type: 'emise', numero: '', date: '2026-12-10', echeance: '2026-12-01', tiers: {},
    lignes: [{ designation: 'x', quantite: 'deux', prixUnitaire: '10', remise: 120, tva: 20 }]
  });
  assert.ok(erreurs.includes('Indiquez le nom du client.'));
  assert.ok(erreurs.includes('Indiquez un numéro de facture.'));
  assert.ok(erreurs.includes("L'échéance est avant la date de la facture."));
  assert.ok(erreurs.includes('Ligne 1 : quantité illisible.'));
  assert.ok(erreurs.includes('Ligne 1 : la remise doit être entre 0 et 100 %.'));
  const vide = OI.validerFacture({ type: 'recue', date: '2026-12-10', tiers: { nom: 'JIRAMA' }, lignes: [{ designation: '' }] });
  assert.deepEqual(vide, ['Ajoutez au moins une ligne avec une désignation et un prix.']);
  const doublon = OI.validerFacture(facture({ id: 'b2' }), [facture()]);
  assert.deepEqual(doublon, ['Le numéro FAC-2026-001 est déjà utilisé par une autre facture.']);
  assert.deepEqual(OI.validerFacture(facture(), [facture()]), []);
});

test('filtres, recherche et tiers connus', () => {
  const liste = [
    facture({ id: '1', date: '2026-11-02', numero: 'FAC-2026-001', tiers: { nom: 'Rakoto SARL', adresse: 'Ancienne' } }),
    facture({ id: '2', date: '2026-12-02', numero: 'FAC-2026-002', tiers: { nom: 'Société Éléphant' } }),
    facture({ id: '3', type: 'recue', numero: 'J-77', date: '2026-12-03', tiers: { nom: 'JIRAMA' }, categorie: 'Électricité et eau', prixTTC: true }),
    facture({ id: '4', date: '2026-12-05', numero: 'FAC-2026-003', tiers: { nom: 'rakoto sarl', adresse: 'Nouvelle' }, brouillon: true })
  ];
  assert.deepEqual(OI.filtrer(liste, {}).map((f) => f.id), ['4', '3', '2', '1']);
  assert.deepEqual(OI.filtrer(liste, { type: 'recue' }).map((f) => f.id), ['3']);
  assert.deepEqual(OI.filtrer(liste, { texte: 'elephant' }).map((f) => f.id), ['2']);
  assert.deepEqual(OI.filtrer(liste, { texte: 'electricite' }).map((f) => f.id), ['3']);
  assert.deepEqual(OI.filtrer(liste, { statut: 'brouillon' }).map((f) => f.id), ['4']);
  assert.deepEqual(OI.filtrer(liste, { statut: 'ouverte', jour: '2026-12-10' }).map((f) => f.id), ['3', '2', '1']);
  assert.deepEqual(OI.filtrer(liste, { annee: 2025 }), []);
  const tiers = OI.tiersConnus(liste, 'emise');
  assert.deepEqual(tiers.map((t) => t.nom), ['rakoto sarl', 'Société Éléphant']);
  assert.equal(tiers[0].adresse, 'Nouvelle');
});

test('tableau de bord', () => {
  const liste = [
    facture({ id: '1', date: '2026-11-02', echeance: '2026-12-02', paiements: [{ date: '2026-12-15', montant: 800000 }] }),
    facture({ id: '2', date: '2026-12-10', echeance: '2026-12-24', numero: 'FAC-2026-002' }),
    facture({ id: '3', type: 'recue', numero: '', date: '2026-12-03', echeance: '2026-12-15', tiers: { nom: 'JIRAMA' }, prixTTC: true,
      lignes: [{ designation: 'Électricité', prixUnitaire: 85000 }] }),
    facture({ id: '4', devise: 'EUR', date: '2026-12-12', echeance: '', lignes: [{ designation: 'Traduction', quantite: 2, prixUnitaire: 150 }] }),
    facture({ id: '5', brouillon: true, numero: 'X' }),
    facture({ id: '6', annulee: true, numero: 'Y' })
  ];
  const r = OI.resume(liste, '2026-12-21');
  assert.deepEqual(r.emises.MGA, { total: 3600000, regle: 800000, reste: 2800000, retard: 1000000, nombre: 2, nbRetard: 1 });
  assert.deepEqual(r.emises.EUR, { total: 300, regle: 0, reste: 300, retard: 0, nombre: 1, nbRetard: 0 });
  assert.equal(r.recues.MGA.retard, 85000);
  assert.equal(r.retards.length, 2);
  assert.equal(r.retards[0].jours, 19);
  assert.deepEqual(r.prochaines.map((p) => [p.facture.id, p.jours]), [['2', 3]]);
  assert.deepEqual(r.moisFacture, { MGA: 1800000, EUR: 300 });
  assert.deepEqual(r.moisEncaisse, { MGA: 800000 });
  assert.deepEqual(r.moisPaye, {});

  const m = OI.parMois(liste, 2026, 'MGA');
  assert.equal(m.emises[10], 1800000);
  assert.equal(m.emises[11], 1800000);
  assert.equal(m.recues[11], 85000);
  assert.equal(m.emises[0], 0);
});

test('export CSV pour Excel', () => {
  const csv = OI.versCsv([
    facture({ tiers: { nom: '=HYPERLINK("x")' }, objet: 'Site; vitrine' }),
    facture({ id: 'r', type: 'recue', numero: '', date: '2026-12-03', devise: 'EUR', tiers: { nom: 'Fournisseur' },
      lignes: [{ designation: 'Papier', quantite: 1, prixUnitaire: 12.5 }] })
  ], '2026-12-21');
  const lignes = csv.trim().split('\r\n');
  assert.equal(lignes.length, 3);
  assert.ok(lignes[0].startsWith('Type;Numéro;Date;Échéance'));
  assert.ok(lignes[1].includes(`;"'=HYPERLINK(""x"")";`));
  assert.ok(lignes[1].includes(';"Site; vitrine";'));
  assert.ok(lignes[1].includes(';1500000;300000;1800000;0;1800000;À encaisser;'));
  assert.ok(lignes[2].includes(';EUR;12,50;0,00;12,50;0,00;12,50;À payer;'));
});

test('montant en lettres en ariary', () => {
  assert.equal(OI.montantEnLettres(1800000, 'MGA', 'fr'), 'Un million huit cent mille ariary');
  assert.equal(OI.montantEnLettres(15000, 'MGA', 'mg'), 'Dimy arivo sy iray alina ariary');
  assert.equal(OI.montantEnLettres(10, 'EUR', 'fr'), '');
  assert.equal(OI.montantEnLettres(-5, 'MGA', 'fr'), '');
});

test('texte de relance', () => {
  const f = OI.ajouterPaiement(facture(), { date: '2026-12-05', montant: 300000 });
  const t = OI.texteRelance(f, { nom: 'Nhoufy Conseil', telephone: '034 00 000 00', paiement: 'MVola : 034 00 000 00' }, '2027-01-10');
  assert.ok(t.includes('la facture n° FAC-2026-001 du 1er décembre 2026 (1 800 000 Ar), arrivée à échéance le 31 décembre 2026, reste à régler.'));
  assert.ok(t.includes('Reste dû : 1 500 000 Ar.'));
  assert.ok(t.includes('MVola : 034 00 000 00'));
  assert.ok(t.trim().endsWith('034 00 000 00'));
  const avant = OI.texteRelance(facture(), {}, '2026-12-20');
  assert.ok(avant.includes('arrive à échéance le 31 décembre 2026.'));
});

test('profil normalisé', () => {
  const p = OI.normaliserProfil({ devise: 'eur', tva: '20', delai: '-4', lettres: 'xx', logo: 'javascript:alert(1)', inconnu: 1 });
  assert.equal(p.devise, 'EUR');
  assert.equal(p.tva, 20);
  assert.equal(p.delai, 0);
  assert.equal(p.lettres, 'fr');
  assert.equal(p.logo, '');
  assert.equal('inconnu' in p, false);
  assert.equal(OI.normaliserProfil({ logo: 'data:image/png;base64,AAAA' }).logo, 'data:image/png;base64,AAAA');
});

test('sauvegarde, lecture et fusion', () => {
  const f1 = facture({ modifieLe: '2026-12-01T10:00:00.000Z' });
  const s = OI.creerSauvegarde({ nom: 'Moi' }, [f1], [{ id: 'p1', factureId: 'a1', nom: 'scan.jpg', type: 'image/jpeg', donnees: 'QUJD' }],
    new Date('2026-12-21T00:00:00Z'));
  assert.equal(s.format, 'openinvoice');
  assert.equal(s.exporteLe, '2026-12-21T00:00:00.000Z');
  const lu = OI.lireSauvegarde('\uFEFF' + JSON.stringify(s));
  assert.equal(lu.profil.nom, 'Moi');
  assert.equal(lu.factures[0].numero, 'FAC-2026-001');
  assert.equal(lu.pieces[0].donnees, 'QUJD');
  assert.throws(() => OI.lireSauvegarde('{"a":1}'), /pas une sauvegarde/);
  assert.throws(() => OI.lireSauvegarde('pas du json'), /JSON illisible/);
  assert.throws(() => OI.lireSauvegarde({ format: 'openinvoice', version: 2, factures: [] }), /plus récente/);
  const malveillant = OI.lireSauvegarde({ format: 'openinvoice', version: 1, factures: [], pieces: [{ id: 'x', donnees: '<script>' }] });
  assert.equal(malveillant.pieces.length, 0);

  const plusRecente = Object.assign({}, f1, { objet: 'modifiée', modifieLe: '2026-12-02T00:00:00.000Z' });
  const plusAncienne = Object.assign({}, f1, { objet: 'ancienne', modifieLe: '2026-11-01T00:00:00.000Z' });
  const nouvelle = facture({ id: 'zz', numero: 'FAC-2026-002' });
  const r1 = OI.fusionner([f1], [plusRecente, nouvelle]);
  assert.equal(r1.ajoutees, 1);
  assert.equal(r1.remplacees, 1);
  assert.equal(r1.factures[0].objet, 'modifiée');
  const r2 = OI.fusionner([f1], [plusAncienne]);
  assert.equal(r2.remplacees, 0);
  assert.equal(r2.factures[0].objet, '');
});

test('noms de fichiers', () => {
  assert.equal(OI.nomDeFichier('Facture FAC/2026:001 Rakoto', 'pdf'), 'Facture FAC-2026-001 Rakoto.pdf');
  assert.equal(OI.nomDeFichier('', 'csv'), 'facture.csv');
});
