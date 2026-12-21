/*!
 * OpenInvoice — moteur de calcul des factures personnelles.
 * Licence MIT.
 *
 * Ce fichier ne dépend de rien et fonctionne tel quel :
 *   - dans un navigateur, avec <script src="openinvoice.js"></script> → objet global `OpenInvoice` ;
 *   - dans Node.js 18 ou plus, avec require("./openinvoice.js").
 *
 * Pour écrire les montants en ariary en toutes lettres, chargez aussi ariary-lettres.js
 * (dans le navigateur, avant ce fichier). Sans lui, tout marche sauf les montants en lettres.
 */
(function (racine, fabrique) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    var lettres = null;
    try { lettres = require('./ariary-lettres.js'); } catch (e) { lettres = null; }
    module.exports = fabrique(lettres);
  } else {
    racine.OpenInvoice = fabrique(racine.AriaryLettres || null);
  }
})(typeof self !== 'undefined' ? self : this, function (AriaryLettres) {
  'use strict';

  var VERSION = '1.0.0';

  // ---------------------------------------------------------------------------
  // Devises
  // ---------------------------------------------------------------------------

  var DEVISES = {
    MGA: { code: 'MGA', symbole: 'Ar', decimales: 0, nom: 'Ariary' },
    EUR: { code: 'EUR', symbole: '€', decimales: 2, nom: 'Euro' },
    USD: { code: 'USD', symbole: '$', decimales: 2, nom: 'Dollar américain' }
  };

  function devise(code) {
    var c = String(code || 'MGA').toUpperCase();
    return DEVISES[c] || { code: c, symbole: c, decimales: 2, nom: c };
  }

  // ---------------------------------------------------------------------------
  // Nombres
  // ---------------------------------------------------------------------------

  /**
   * Lit un nombre écrit à la française ou à l'anglaise :
   * « 1 500 », « 1 500,50 », « 1.250.000 », « 1,250.75 », « 12.5 ». Renvoie NaN si illisible.
   */
  function lireNombre(valeur) {
    if (typeof valeur === 'number') return isFinite(valeur) ? valeur : NaN;
    if (valeur === null || valeur === undefined) return NaN;
    var s = String(valeur).replace(/[\s\u00a0\u202f']/g, '').replace(/(ar|mga|€|eur|usd|\$|%)$/i, '');
    if (s === '' || s === '-' || s === '+') return NaN;
    var virgule = s.lastIndexOf(',');
    var point = s.lastIndexOf('.');
    if (virgule >= 0 && point >= 0) {
      if (virgule > point) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (virgule >= 0) {
      s = (s.split(',').length > 2) ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if (point >= 0 && s.split('.').length > 2) {
      s = s.replace(/\./g, '');
    }
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }

  /** Arrondi au plus proche, les moitiés loin de zéro (2,5 → 3 ; -2,5 → -3). */
  function arrondir(x, decimales) {
    var d = decimales || 0;
    var signe = x < 0 ? -1 : 1;
    var n = Math.round(Number(Math.abs(x) + 'e' + d));
    return signe * Number(n + 'e-' + d) || 0;
  }

  function enCentimes(montant, dec) { return Math.round(Number(montant + 'e' + dec)); }
  function depuisCentimes(n, dec) { return Number(n + 'e-' + dec); }

  /** Affiche un montant : « 1 500 000 Ar », « 1 234,50 € », « 99,90 $ ». */
  function formaterMontant(montant, code) {
    var d = devise(code);
    var n = arrondir(Number(montant) || 0, d.decimales);
    var negatif = n < 0;
    var txt = Math.abs(n).toFixed(d.decimales);
    var parties = txt.split('.');
    var entier = parties[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    var resultat = entier + (parties[1] ? ',' + parties[1] : '');
    return (negatif ? '-' : '') + resultat + ' ' + d.symbole;
  }

  /** Affiche un nombre sans devise (quantités, taux) : 1,5 ; 20 ; 1 000. */
  function formaterNombre(n) {
    var x = Number(n) || 0;
    var txt = String(arrondir(x, 4));
    var parties = txt.split('.');
    return parties[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (parties[1] ? ',' + parties[1] : '');
  }

  // ---------------------------------------------------------------------------
  // Dates (texte AAAA-MM-JJ, sans fuseau)
  // ---------------------------------------------------------------------------

  function deuxChiffres(n) { return (n < 10 ? '0' : '') + n; }

  /** Date du jour (heure locale) en AAAA-MM-JJ. */
  function aujourdhui(date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + deuxChiffres(d.getMonth() + 1) + '-' + deuxChiffres(d.getDate());
  }

  function dateValide(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    var p = iso.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  function versJours(iso) {
    var p = iso.split('-').map(Number);
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
  }

  function ajouterJours(iso, n) {
    if (!dateValide(iso)) return '';
    var d = new Date((versJours(iso) + (Number(n) || 0)) * 86400000);
    return d.getUTCFullYear() + '-' + deuxChiffres(d.getUTCMonth() + 1) + '-' + deuxChiffres(d.getUTCDate());
  }

  /** Nombre de jours de a à b (positif si b est après a). */
  function joursEntre(a, b) {
    if (!dateValide(a) || !dateValide(b)) return NaN;
    return versJours(b) - versJours(a);
  }

  /** 2026-12-21 → 21/12/2026 */
  function formaterDate(iso) {
    if (!dateValide(iso)) return '';
    var p = iso.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  var MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
    'septembre', 'octobre', 'novembre', 'décembre'];

  /** 2026-12-21 → 21 décembre 2026 */
  function formaterDateLongue(iso) {
    if (!dateValide(iso)) return '';
    var p = iso.split('-').map(Number);
    return (p[2] === 1 ? '1er' : p[2]) + ' ' + MOIS[p[1] - 1] + ' ' + p[0];
  }

  // ---------------------------------------------------------------------------
  // Factures : forme normale
  // ---------------------------------------------------------------------------

  var TYPES = ['emise', 'recue'];

  var MODES_PAIEMENT = ['Espèces', 'MVola', 'Orange Money', 'Airtel Money', 'Virement', 'Chèque', 'Carte bancaire', 'Autre'];

  var CATEGORIES_RECUES = ['Électricité et eau', 'Internet et téléphone', 'Loyer', 'Courses', 'Fournitures',
    'Transport', 'Santé', 'Scolarité', 'Assurance', 'Services', 'Matériel', 'Autre'];

  var compteurId = 0;
  function nouvelId(prefixe) {
    compteurId += 1;
    var hasard = Math.floor(Math.random() * 1e9).toString(36);
    return (prefixe || 'f') + Date.now().toString(36) + compteurId.toString(36) + hasard;
  }

  function texte(v, max) {
    if (v === null || v === undefined) return '';
    var s = String(v).replace(/\r\n?/g, '\n');
    return max ? s.slice(0, max) : s;
  }

  function nombreOu(v, defaut) {
    var n = lireNombre(v);
    return isNaN(n) ? defaut : n;
  }

  function normaliserTiers(t) {
    t = t || {};
    return {
      nom: texte(t.nom, 200).trim(),
      adresse: texte(t.adresse, 500),
      telephone: texte(t.telephone, 60),
      email: texte(t.email, 200),
      nif: texte(t.nif, 60),
      stat: texte(t.stat, 60)
    };
  }

  function normaliserLigne(l) {
    l = l || {};
    return {
      designation: texte(l.designation, 1000),
      quantite: nombreOu(l.quantite, 1),
      prixUnitaire: nombreOu(l.prixUnitaire, 0),
      remise: nombreOu(l.remise, 0),
      tva: nombreOu(l.tva, 0)
    };
  }

  function normaliserPaiement(p) {
    p = p || {};
    return {
      id: texte(p.id, 80) || nouvelId('p'),
      date: dateValide(p.date) ? p.date : '',
      montant: nombreOu(p.montant, 0),
      mode: texte(p.mode, 60),
      reference: texte(p.reference, 200)
    };
  }

  /** Remet une facture (saisie, importée…) dans sa forme normale, avec des valeurs par défaut. */
  function normaliserFacture(f) {
    f = f || {};
    var type = TYPES.indexOf(f.type) >= 0 ? f.type : 'emise';
    return {
      id: texte(f.id, 80) || nouvelId('f'),
      type: type,
      numero: texte(f.numero, 80).trim(),
      date: dateValide(f.date) ? f.date : '',
      echeance: dateValide(f.echeance) ? f.echeance : '',
      tiers: normaliserTiers(f.tiers),
      objet: texte(f.objet, 300),
      categorie: texte(f.categorie, 100),
      devise: devise(f.devise).code,
      prixTTC: f.prixTTC === true,
      lignes: Array.isArray(f.lignes) ? f.lignes.map(normaliserLigne) : [],
      paiements: Array.isArray(f.paiements) ? f.paiements.map(normaliserPaiement) : [],
      notes: texte(f.notes, 4000),
      conditions: texte(f.conditions, 2000),
      brouillon: f.brouillon === true,
      annulee: f.annulee === true,
      pieces: Array.isArray(f.pieces) ? f.pieces.map(function (p) { return texte(p, 80); }).filter(Boolean) : [],
      creeLe: texte(f.creeLe, 40),
      modifieLe: texte(f.modifieLe, 40)
    };
  }

  // ---------------------------------------------------------------------------
  // Calculs
  // ---------------------------------------------------------------------------

  /**
   * Calcule une facture. Les montants sont arrondis à l'unité de la devise
   * (1 Ar ; 0,01 € ou $). La TVA est calculée par taux, sur le total de chaque taux.
   * Avec `prixTTC: true`, les prix saisis comprennent la TVA (pratique pour une facture reçue).
   */
  function calculerFacture(facture) {
    var f = normaliserFacture(facture);
    var dec = devise(f.devise).decimales;
    var parTaux = {};
    var lignes = f.lignes.map(function (l) {
      var brut = enCentimes(arrondir(l.quantite * l.prixUnitaire, dec), dec);
      var remise = Math.round(brut * Math.min(Math.max(l.remise, 0), 100) / 100);
      var montant = brut - remise;
      var cle = String(arrondir(l.tva, 4));
      parTaux[cle] = (parTaux[cle] || 0) + montant;
      return {
        designation: l.designation,
        quantite: l.quantite,
        prixUnitaire: l.prixUnitaire,
        remise: l.remise,
        tva: l.tva,
        montantRemise: depuisCentimes(remise, dec),
        montant: depuisCentimes(montant, dec)
      };
    });

    var ht = 0;
    var tva = 0;
    var tvaParTaux = Object.keys(parTaux).map(Number).sort(function (a, b) { return a - b; }).map(function (taux) {
      var somme = parTaux[String(taux)];
      var baseHT;
      var montantTVA;
      if (f.prixTTC) {
        montantTVA = Math.round(somme * taux / (100 + taux));
        baseHT = somme - montantTVA;
      } else {
        baseHT = somme;
        montantTVA = Math.round(somme * taux / 100);
      }
      ht += baseHT;
      tva += montantTVA;
      return { taux: taux, base: depuisCentimes(baseHT, dec), montant: depuisCentimes(montantTVA, dec) };
    });

    var ttc = ht + tva;
    var paye = 0;
    f.paiements.forEach(function (p) { paye += enCentimes(arrondir(p.montant, dec), dec); });

    return {
      devise: f.devise,
      lignes: lignes,
      // Sans aucune TVA (non assujetti), pas de ligne « TVA 0 % » à afficher.
      tvaParTaux: tvaParTaux.some(function (t) { return t.taux !== 0; }) ? tvaParTaux : [],
      totalHT: depuisCentimes(ht, dec),
      totalTVA: depuisCentimes(tva, dec),
      totalTTC: depuisCentimes(ttc, dec),
      paye: depuisCentimes(paye, dec),
      reste: depuisCentimes(ttc - paye, dec)
    };
  }

  /**
   * Statut d'une facture à une date donnée :
   * « brouillon », « annulee », « payee », « en-retard », « partielle » ou « a-regler ».
   */
  function statut(facture, jour) {
    var f = normaliserFacture(facture);
    if (f.annulee) return 'annulee';
    if (f.brouillon) return 'brouillon';
    var c = calculerFacture(f);
    if (c.reste <= 0) return 'payee';
    var j = jour || aujourdhui();
    if (f.echeance && j > f.echeance) return 'en-retard';
    if (c.paye > 0) return 'partielle';
    return 'a-regler';
  }

  var LIBELLES = {
    brouillon: 'Brouillon',
    annulee: 'Annulée',
    payee: 'Payée',
    'en-retard': 'En retard',
    partielle: 'Payée en partie',
    'a-regler': 'À régler'
  };

  /** Libellé d'un statut ; « À encaisser » ou « À payer » selon le type. */
  function libelleStatut(s, type) {
    if (s === 'a-regler') return type === 'recue' ? 'À payer' : 'À encaisser';
    if (s === 'payee' && type === 'emise') return 'Encaissée';
    return LIBELLES[s] || s;
  }

  function estOuverte(f, jour) {
    var s = statut(f, jour);
    return s === 'a-regler' || s === 'partielle' || s === 'en-retard';
  }

  // ---------------------------------------------------------------------------
  // Numérotation
  // ---------------------------------------------------------------------------

  var MODELE_NUMERO = 'FAC-{AAAA}-{NNN}';

  /**
   * Numéro suivant selon un modèle : {AAAA} année, {AA} année sur 2 chiffres, {MM} mois,
   * {N}, {NN}, {NNN}… compteur avec le nombre de chiffres voulu.
   * Le compteur repart à 1 quand la partie fixe change (nouvelle année avec {AAAA}, par exemple).
   */
  function prochainNumero(factures, modele, date) {
    var m = texte(modele || MODELE_NUMERO, 80) || MODELE_NUMERO;
    var j = dateValide(date) ? date : aujourdhui();
    var rendu = m.replace(/\{AAAA\}/g, j.slice(0, 4)).replace(/\{AA\}/g, j.slice(2, 4)).replace(/\{MM\}/g, j.slice(5, 7));
    var jeton = /\{(N+)\}/.exec(rendu);
    if (!jeton) {
      rendu = rendu + '-{NNN}';
      jeton = /\{(N+)\}/.exec(rendu);
    }
    var avant = rendu.slice(0, jeton.index);
    var apres = rendu.slice(jeton.index + jeton[0].length);
    var largeur = jeton[1].length;
    var max = 0;
    (factures || []).forEach(function (f) {
      if (!f || f.type === 'recue') return;
      var num = String(f.numero || '');
      if (num.length <= avant.length + apres.length) return;
      if (num.slice(0, avant.length) !== avant || num.slice(num.length - apres.length) !== apres) return;
      var milieu = num.slice(avant.length, num.length - apres.length);
      if (/^\d+$/.test(milieu)) max = Math.max(max, Number(milieu));
    });
    var suivant = String(max + 1);
    while (suivant.length < largeur) suivant = '0' + suivant;
    return avant + suivant + apres;
  }

  // ---------------------------------------------------------------------------
  // Création et contrôle
  // ---------------------------------------------------------------------------

  function profilParDefaut() {
    return {
      nom: '',
      activite: '',
      adresse: '',
      telephone: '',
      email: '',
      nif: '',
      stat: '',
      paiement: '',
      mentions: '',
      devise: 'MGA',
      tva: 0,
      delai: 30,
      modeleNumero: MODELE_NUMERO,
      lettres: 'fr',
      logo: ''
    };
  }

  function normaliserProfil(p) {
    var d = profilParDefaut();
    p = p || {};
    var r = {};
    Object.keys(d).forEach(function (k) {
      if (typeof d[k] === 'number') r[k] = nombreOu(p[k], d[k]);
      else r[k] = p[k] === undefined || p[k] === null ? d[k] : texte(p[k], k === 'logo' ? 2000000 : 2000);
    });
    r.devise = devise(r.devise).code;
    if (['fr', 'mg', 'les-deux', 'aucune'].indexOf(r.lettres) < 0) r.lettres = 'fr';
    if (r.logo && !/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/.test(r.logo)) r.logo = '';
    r.delai = Math.max(0, Math.round(r.delai));
    r.modeleNumero = r.modeleNumero || MODELE_NUMERO;
    return r;
  }

  /** Nouvelle facture prête à remplir. `type` : « emise » (à envoyer) ou « recue » (à payer). */
  function nouvelleFacture(type, profil, factures, jour) {
    var p = normaliserProfil(profil);
    var j = jour || aujourdhui();
    var emise = type !== 'recue';
    return normaliserFacture({
      type: emise ? 'emise' : 'recue',
      numero: emise ? prochainNumero(factures, p.modeleNumero, j) : '',
      date: j,
      echeance: emise ? ajouterJours(j, p.delai) : '',
      devise: p.devise,
      prixTTC: !emise,
      lignes: [{ designation: '', quantite: 1, prixUnitaire: 0, remise: 0, tva: emise ? p.tva : 0 }],
      conditions: emise ? p.mentions : ''
    });
  }

  /** Copie d'une facture comme nouvelle facture (nouveau numéro, date du jour, sans paiement). */
  function dupliquer(facture, profil, factures, jour) {
    var f = normaliserFacture(facture);
    var p = normaliserProfil(profil);
    var j = jour || aujourdhui();
    var delai = f.date && f.echeance ? joursEntre(f.date, f.echeance) : (f.type === 'emise' ? p.delai : NaN);
    var copie = normaliserFacture(f);
    copie.id = nouvelId('f');
    copie.numero = f.type === 'emise' ? prochainNumero(factures, p.modeleNumero, j) : '';
    copie.date = j;
    copie.echeance = isNaN(delai) ? '' : ajouterJours(j, delai);
    copie.paiements = [];
    copie.pieces = [];
    copie.annulee = false;
    copie.brouillon = false;
    copie.creeLe = '';
    copie.modifieLe = '';
    return copie;
  }

  /** Liste des problèmes à corriger avant d'enregistrer (tableau vide si tout va bien). */
  function validerFacture(facture, autres) {
    var f = normaliserFacture(facture);
    var e = [];
    if (!f.tiers.nom) e.push(f.type === 'emise' ? 'Indiquez le nom du client.' : 'Indiquez le nom du fournisseur.');
    if (!f.date) e.push('Indiquez une date valide.');
    if (f.echeance && f.date && f.echeance < f.date) e.push("L'échéance est avant la date de la facture.");
    if (f.type === 'emise' && !f.numero) e.push('Indiquez un numéro de facture.');
    if (f.type === 'emise' && f.numero && Array.isArray(autres)) {
      var doublon = autres.some(function (a) {
        return a && a.id !== f.id && a.type === 'emise' && String(a.numero).trim().toLowerCase() === f.numero.toLowerCase();
      });
      if (doublon) e.push('Le numéro ' + f.numero + ' est déjà utilisé par une autre facture.');
    }
    var utiles = f.lignes.filter(function (l) { return l.designation.trim() || l.prixUnitaire; });
    if (!utiles.length) e.push('Ajoutez au moins une ligne avec une désignation et un prix.');
    var source = Array.isArray(facture && facture.lignes) ? facture.lignes : [];
    source.forEach(function (l, i) {
      var n = i + 1;
      if (!l) return;
      if (isNaN(lireNombre(l.quantite === undefined ? 1 : l.quantite))) e.push('Ligne ' + n + ' : quantité illisible.');
      if (isNaN(lireNombre(l.prixUnitaire === undefined ? 0 : l.prixUnitaire))) e.push('Ligne ' + n + ' : prix illisible.');
      var r = lireNombre(l.remise === undefined || l.remise === '' ? 0 : l.remise);
      if (isNaN(r) || r < 0 || r > 100) e.push('Ligne ' + n + ' : la remise doit être entre 0 et 100 %.');
      var t = lireNombre(l.tva === undefined || l.tva === '' ? 0 : l.tva);
      if (isNaN(t) || t < 0 || t > 100) e.push('Ligne ' + n + ' : le taux de TVA doit être entre 0 et 100 %.');
    });
    f.lignes.forEach(function (l, i) {
      if (l.quantite < 0) e.push('Ligne ' + (i + 1) + ' : la quantité ne peut pas être négative.');
    });
    return e;
  }

  /** Ajoute un paiement ; renvoie une nouvelle facture (l'originale n'est pas modifiée). */
  function ajouterPaiement(facture, paiement) {
    var f = normaliserFacture(facture);
    var p = normaliserPaiement(paiement);
    if (!(p.montant > 0)) throw new RangeError('Le montant du paiement doit être positif.');
    if (!p.date) throw new RangeError('Indiquez la date du paiement.');
    f.paiements = f.paiements.concat([p]);
    f.paiements.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return f;
  }

  function retirerPaiement(facture, idPaiement) {
    var f = normaliserFacture(facture);
    f.paiements = f.paiements.filter(function (p) { return p.id !== idPaiement; });
    return f;
  }

  // ---------------------------------------------------------------------------
  // Listes, tableau de bord, exports
  // ---------------------------------------------------------------------------

  function minuscules(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  /**
   * Filtre et trie (plus récentes d'abord).
   * criteres : { type, statut ("ouverte" pour toutes les non réglées), annee, texte, jour }
   */
  function filtrer(factures, criteres) {
    var c = criteres || {};
    var jour = c.jour || aujourdhui();
    var cherche = minuscules(c.texte).trim();
    return (factures || []).filter(function (f) {
      if (c.type && f.type !== c.type) return false;
      if (c.annee && String(f.date || '').slice(0, 4) !== String(c.annee)) return false;
      if (c.statut) {
        if (c.statut === 'ouverte') { if (!estOuverte(f, jour)) return false; } else if (statut(f, jour) !== c.statut) return false;
      }
      if (cherche) {
        var botte = minuscules([f.numero, f.tiers && f.tiers.nom, f.objet, f.categorie, f.notes]
          .concat((f.lignes || []).map(function (l) { return l.designation; })).join(' '));
        if (botte.indexOf(cherche) < 0) return false;
      }
      return true;
    }).sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return String(b.numero).localeCompare(String(a.numero), 'fr', { numeric: true });
    });
  }

  /** Clients ou fournisseurs déjà utilisés, avec leurs dernières coordonnées. */
  function tiersConnus(factures, type) {
    var parNom = {};
    (factures || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (f) {
      if (type && f.type !== type) return;
      var t = normaliserTiers(f.tiers);
      if (!t.nom) return;
      parNom[minuscules(t.nom)] = t;
    });
    return Object.keys(parNom).map(function (k) { return parNom[k]; })
      .sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
  }

  function cumul(table, code) {
    if (!table[code]) table[code] = { total: 0, regle: 0, reste: 0, retard: 0, nombre: 0, nbRetard: 0 };
    return table[code];
  }

  /**
   * Chiffres du tableau de bord à une date donnée, par devise.
   * Les brouillons et les factures annulées ne comptent pas.
   */
  function resume(factures, jour) {
    var j = jour || aujourdhui();
    var mois = j.slice(0, 7);
    var r = {
      emises: {}, recues: {},
      moisFacture: {}, moisEncaisse: {}, moisPaye: {},
      retards: [], prochaines: []
    };
    (factures || []).forEach(function (brute) {
      var f = normaliserFacture(brute);
      var s = statut(f, j);
      if (s === 'brouillon' || s === 'annulee') return;
      var c = calculerFacture(f);
      var dec = devise(f.devise).decimales;
      var groupe = f.type === 'emise' ? r.emises : r.recues;
      var t = cumul(groupe, f.devise);
      t.nombre += 1;
      t.total = arrondir(t.total + c.totalTTC, dec);
      t.regle = arrondir(t.regle + c.paye, dec);
      if (c.reste > 0) t.reste = arrondir(t.reste + c.reste, dec);
      if (s === 'en-retard') {
        t.retard = arrondir(t.retard + c.reste, dec);
        t.nbRetard += 1;
        r.retards.push({ facture: f, reste: c.reste, jours: joursEntre(f.echeance, j) });
      } else if (c.reste > 0 && f.echeance && joursEntre(j, f.echeance) <= 7) {
        r.prochaines.push({ facture: f, reste: c.reste, jours: joursEntre(j, f.echeance) });
      }
      if (f.type === 'emise' && f.date.slice(0, 7) === mois) {
        r.moisFacture[f.devise] = arrondir((r.moisFacture[f.devise] || 0) + c.totalTTC, dec);
      }
      f.paiements.forEach(function (p) {
        if (p.date.slice(0, 7) !== mois) return;
        var cible = f.type === 'emise' ? r.moisEncaisse : r.moisPaye;
        cible[f.devise] = arrondir((cible[f.devise] || 0) + p.montant, dec);
      });
    });
    r.retards.sort(function (a, b) { return b.jours - a.jours; });
    r.prochaines.sort(function (a, b) { return a.jours - b.jours; });
    return r;
  }

  /** Totaux TTC par mois pour une année : { emises: [12], recues: [12] } dans une devise. */
  function parMois(factures, annee, code) {
    var d = devise(code);
    var r = { emises: [], recues: [] };
    for (var i = 0; i < 12; i++) { r.emises.push(0); r.recues.push(0); }
    (factures || []).forEach(function (brute) {
      var f = normaliserFacture(brute);
      if (f.brouillon || f.annulee || f.devise !== d.code) return;
      if (f.date.slice(0, 4) !== String(annee)) return;
      var m = Number(f.date.slice(5, 7)) - 1;
      var cible = f.type === 'emise' ? r.emises : r.recues;
      cible[m] = arrondir(cible[m] + calculerFacture(f).totalTTC, d.decimales);
    });
    return r;
  }

  function celluleCsv(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = "'" + s; // évite qu'Excel lise une formule
    if (/[;"\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function nombreCsv(n, dec) {
    return arrondir(n, dec).toFixed(dec).replace('.', ',');
  }

  /** Export CSV (séparateur « ; », virgule décimale), lisible dans Excel en français. */
  function versCsv(factures, jour) {
    var j = jour || aujourdhui();
    var entetes = ['Type', 'Numéro', 'Date', 'Échéance', 'Client ou fournisseur', 'NIF', 'Objet', 'Catégorie', 'Devise',
      'Total HT', 'TVA', 'Total TTC', 'Réglé', 'Reste', 'Statut', 'Dernier paiement'];
    var lignes = [entetes.map(celluleCsv).join(';')];
    filtrer(factures, { jour: j }).slice().reverse().forEach(function (brute) {
      var f = normaliserFacture(brute);
      var c = calculerFacture(f);
      var dec = devise(f.devise).decimales;
      var s = statut(f, j);
      var dernier = f.paiements.length ? f.paiements[f.paiements.length - 1].date : '';
      lignes.push([
        f.type === 'emise' ? 'Émise' : 'Reçue', f.numero, formaterDate(f.date), formaterDate(f.echeance),
        f.tiers.nom, f.tiers.nif, f.objet, f.categorie, f.devise,
        nombreCsv(c.totalHT, dec), nombreCsv(c.totalTVA, dec), nombreCsv(c.totalTTC, dec),
        nombreCsv(c.paye, dec), nombreCsv(c.reste, dec), libelleStatut(s, f.type), formaterDate(dernier)
      ].map(celluleCsv).join(';'));
    });
    return lignes.join('\r\n') + '\r\n';
  }

  // ---------------------------------------------------------------------------
  // Montant en lettres, relance
  // ---------------------------------------------------------------------------

  /** Montant en toutes lettres (ariary seulement). `langue` : « fr » ou « mg ». '' si impossible. */
  function montantEnLettres(montant, code, langue) {
    if (!AriaryLettres || devise(code).code !== 'MGA') return '';
    var n = arrondir(Number(montant) || 0, 0);
    if (n < 0 || n > AriaryLettres.MAX) return '';
    try {
      return AriaryLettres.enLettres(n, { langue: langue === 'mg' ? 'mg' : 'fr', majuscule: 'premiere' });
    } catch (e) {
      return '';
    }
  }

  /** Texte de relance poli pour une facture émise non réglée, à copier dans un e-mail ou un message. */
  function texteRelance(facture, profil, jour) {
    var f = normaliserFacture(facture);
    var p = normaliserProfil(profil);
    var j = jour || aujourdhui();
    var c = calculerFacture(f);
    var retard = f.echeance ? joursEntre(f.echeance, j) : 0;
    var l = [];
    l.push('Bonjour,');
    l.push('');
    var phrase = 'Sauf erreur de ma part, la facture n° ' + f.numero + ' du ' + formaterDateLongue(f.date) +
      ' (' + formaterMontant(c.totalTTC, f.devise) + ')';
    if (f.echeance && retard > 0) {
      phrase += ', arrivée à échéance le ' + formaterDateLongue(f.echeance) + ', reste à régler.';
    } else if (f.echeance) {
      phrase += ' arrive à échéance le ' + formaterDateLongue(f.echeance) + '.';
    } else {
      phrase += ' reste à régler.';
    }
    l.push(phrase);
    if (c.paye > 0) l.push('Montant déjà reçu : ' + formaterMontant(c.paye, f.devise) + '. Reste dû : ' + formaterMontant(c.reste, f.devise) + '.');
    else l.push('Montant dû : ' + formaterMontant(c.reste, f.devise) + '.');
    if (p.paiement) { l.push(''); l.push('Pour le règlement :'); l.push(p.paiement); }
    l.push('');
    l.push('Si le paiement a déjà été fait, merci de ne pas tenir compte de ce message.');
    l.push('');
    l.push('Cordialement,');
    if (p.nom) l.push(p.nom);
    if (p.telephone) l.push(p.telephone);
    return l.join('\n');
  }

  // ---------------------------------------------------------------------------
  // Sauvegarde
  // ---------------------------------------------------------------------------

  var FORMAT = 'openinvoice';

  /** Objet de sauvegarde à enregistrer en JSON. `pieces` : [{ id, factureId, nom, type, donnees (base64) }]. */
  function creerSauvegarde(profil, factures, pieces, maintenant) {
    return {
      format: FORMAT,
      version: 1,
      application: 'OpenInvoice ' + VERSION,
      exporteLe: (maintenant || new Date()).toISOString(),
      profil: normaliserProfil(profil),
      factures: (factures || []).map(normaliserFacture),
      pieces: (pieces || []).map(function (p) {
        return { id: texte(p.id, 80), factureId: texte(p.factureId, 80), nom: texte(p.nom, 300), type: texte(p.type, 100), donnees: String(p.donnees || '') };
      })
    };
  }

  /** Lit une sauvegarde (texte JSON ou objet). Lève une erreur si ce n'en est pas une. */
  function lireSauvegarde(entree) {
    var obj = entree;
    if (typeof entree === 'string') {
      try { obj = JSON.parse(entree.replace(/^\uFEFF/, '')); } catch (e) { throw new Error("Ce fichier n'est pas une sauvegarde OpenInvoice (JSON illisible)."); }
    }
    if (!obj || obj.format !== FORMAT || !Array.isArray(obj.factures)) {
      throw new Error("Ce fichier n'est pas une sauvegarde OpenInvoice.");
    }
    if (Number(obj.version) > 1) throw new Error('Cette sauvegarde vient d\'une version plus récente d\'OpenInvoice.');
    var pieces = Array.isArray(obj.pieces) ? obj.pieces.filter(function (p) {
      return p && typeof p.id === 'string' && p.id && typeof p.donnees === 'string' && /^[A-Za-z0-9+/=\s]*$/.test(p.donnees);
    }).map(function (p) {
      return { id: texte(p.id, 80), factureId: texte(p.factureId, 80), nom: texte(p.nom, 300) || 'piece', type: texte(p.type, 100), donnees: p.donnees.replace(/\s/g, '') };
    }) : [];
    return {
      profil: obj.profil ? normaliserProfil(obj.profil) : null,
      factures: obj.factures.filter(function (f) { return f && typeof f === 'object'; }).map(normaliserFacture),
      pieces: pieces
    };
  }

  /**
   * Fusionne des factures importées avec celles déjà là : une facture de même identifiant
   * est remplacée seulement si la copie importée a été modifiée plus tard.
   */
  function fusionner(existantes, importees) {
    var parId = {};
    var ordre = [];
    (existantes || []).forEach(function (f) { parId[f.id] = f; ordre.push(f.id); });
    var ajoutees = 0;
    var remplacees = 0;
    (importees || []).forEach(function (f) {
      var actuelle = parId[f.id];
      if (!actuelle) { parId[f.id] = f; ordre.push(f.id); ajoutees += 1; return; }
      if (String(f.modifieLe || '') > String(actuelle.modifieLe || '')) { parId[f.id] = f; remplacees += 1; }
    });
    return { factures: ordre.map(function (id) { return parId[id]; }), ajoutees: ajoutees, remplacees: remplacees };
  }

  /** Nom de fichier sans caractères gênants : « Facture FAC-2026-001 Rakoto.pdf ». */
  function nomDeFichier(base, extension) {
    var s = String(base || 'facture').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);
    return (s || 'facture') + (extension ? '.' + extension.replace(/^\./, '') : '');
  }

  return {
    VERSION: VERSION,
    DEVISES: DEVISES,
    MODES_PAIEMENT: MODES_PAIEMENT,
    CATEGORIES_RECUES: CATEGORIES_RECUES,
    MODELE_NUMERO: MODELE_NUMERO,
    devise: devise,
    lireNombre: lireNombre,
    arrondir: arrondir,
    formaterMontant: formaterMontant,
    formaterNombre: formaterNombre,
    aujourdhui: aujourdhui,
    dateValide: dateValide,
    ajouterJours: ajouterJours,
    joursEntre: joursEntre,
    formaterDate: formaterDate,
    formaterDateLongue: formaterDateLongue,
    nouvelId: nouvelId,
    normaliserFacture: normaliserFacture,
    normaliserProfil: normaliserProfil,
    profilParDefaut: profilParDefaut,
    calculerFacture: calculerFacture,
    statut: statut,
    libelleStatut: libelleStatut,
    estOuverte: estOuverte,
    prochainNumero: prochainNumero,
    nouvelleFacture: nouvelleFacture,
    dupliquer: dupliquer,
    validerFacture: validerFacture,
    ajouterPaiement: ajouterPaiement,
    retirerPaiement: retirerPaiement,
    filtrer: filtrer,
    tiersConnus: tiersConnus,
    resume: resume,
    parMois: parMois,
    versCsv: versCsv,
    montantEnLettres: montantEnLettres,
    texteRelance: texteRelance,
    creerSauvegarde: creerSauvegarde,
    lireSauvegarde: lireSauvegarde,
    fusionner: fusionner,
    nomDeFichier: nomDeFichier
  };
});
