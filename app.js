/* OpenInvoice — interface de la page. Licence MIT. */
(function () {
  'use strict';

  var OI = window.OpenInvoice;
  var $ = function (id) { return document.getElementById(id); };

  var etat = {
    factures: [],
    profil: OI.profilParDefaut(),
    courante: null,      // id de la facture affichée
    ignorerAdresse: false,
    edition: null,       // { facture, nouvelle, ajoutees, retirees, modifie, adresse }
    vue: 'tableau'
  };

  var TAILLE_MAX_PIECE = 10 * 1000 * 1000;

  // ---------------------------------------------------------------------------
  // Petits outils
  // ---------------------------------------------------------------------------

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function montant(n, devise) { return OI.formaterMontant(n, devise); }

  function message(el, texte, sorte) {
    el.textContent = texte || '';
    el.classList.remove('ok', 'erreur');
    if (sorte) el.classList.add(sorte);
  }

  function telecharger(blob, nom) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nom;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function formaterTaille(octets) {
    if (octets < 1000) return octets + ' o';
    if (octets < 1e6) return Math.round(octets / 1000) + ' Ko';
    return (Math.round(octets / 1e5) / 10).toString().replace('.', ',') + ' Mo';
  }

  function lireFichier(fichier, comme) {
    return new Promise(function (resoudre, rejeter) {
      var l = new FileReader();
      l.onload = function () { resoudre(l.result); };
      l.onerror = function () { rejeter(l.error); };
      if (comme === 'texte') l.readAsText(fichier);
      else if (comme === 'url') l.readAsDataURL(fichier);
      else l.readAsArrayBuffer(fichier);
    });
  }

  // Les pièces jointes sont gardées en ArrayBuffer : tous les navigateurs savent les stocker.
  function octetsEnBase64(tampon) {
    var octets = new Uint8Array(tampon);
    var morceaux = [];
    for (var i = 0; i < octets.length; i += 0x8000) {
      morceaux.push(String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000)));
    }
    return btoa(morceaux.join(''));
  }

  function base64EnOctets(b64) {
    var bin = atob(b64);
    var octets = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
    return octets.buffer;
  }

  function blobDePiece(piece) {
    return new Blob([piece.donnees], { type: piece.type || 'application/octet-stream' });
  }

  function trouver(id) {
    for (var i = 0; i < etat.factures.length; i++) if (etat.factures[i].id === id) return etat.factures[i];
    return null;
  }

  function nomTiers(f) { return (f.tiers && f.tiers.nom) || '(sans nom)'; }

  function libelleNumero(f) {
    return f.numero || (f.type === 'recue' ? 'Sans numéro' : '—');
  }

  // ---------------------------------------------------------------------------
  // Stockage (IndexedDB, sinon mémoire seulement)
  // ---------------------------------------------------------------------------

  var Stockage = (function () {
    var base = null;
    var memoire = { factures: {}, pieces: {}, reglages: {} };
    var CLES = { factures: 'id', pieces: 'id', reglages: 'cle' };

    function ouvrir() {
      return new Promise(function (resoudre) {
        if (!window.indexedDB) { resoudre(false); return; }
        var demande;
        try { demande = indexedDB.open('openinvoice', 1); } catch (e) { resoudre(false); return; }
        demande.onupgradeneeded = function () {
          var db = demande.result;
          Object.keys(CLES).forEach(function (nom) {
            if (!db.objectStoreNames.contains(nom)) db.createObjectStore(nom, { keyPath: CLES[nom] });
          });
        };
        demande.onsuccess = function () { base = demande.result; resoudre(true); };
        demande.onerror = function () { resoudre(false); };
        demande.onblocked = function () { resoudre(false); };
      });
    }

    function requete(magasin, mode, action) {
      return new Promise(function (resoudre, rejeter) {
        var tx = base.transaction(magasin, mode);
        var r = action(tx.objectStore(magasin));
        tx.oncomplete = function () { resoudre(r && r.result); };
        tx.onerror = function () { rejeter(tx.error); };
        tx.onabort = function () { rejeter(tx.error || new Error('Enregistrement interrompu')); };
      });
    }

    return {
      ouvrir: ouvrir,
      persistant: function () { return !!base; },
      tout: function (m) {
        if (!base) return Promise.resolve(Object.keys(memoire[m]).map(function (k) { return memoire[m][k]; }));
        return requete(m, 'readonly', function (s) { return s.getAll(); });
      },
      lire: function (m, cle) {
        if (!base) return Promise.resolve(memoire[m][cle]);
        return requete(m, 'readonly', function (s) { return s.get(cle); });
      },
      mettre: function (m, obj) {
        if (!base) { memoire[m][obj[CLES[m]]] = obj; return Promise.resolve(); }
        return requete(m, 'readwrite', function (s) { return s.put(obj); });
      },
      supprimer: function (m, cle) {
        if (!base) { delete memoire[m][cle]; return Promise.resolve(); }
        return requete(m, 'readwrite', function (s) { return s.delete(cle); });
      },
      vider: function (m) {
        if (!base) { memoire[m] = {}; return Promise.resolve(); }
        return requete(m, 'readwrite', function (s) { return s.clear(); });
      }
    };
  })();

  async function demanderPersistance() {
    try {
      if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
    } catch (e) { /* facultatif */ }
  }

  async function enregistrerFacture(f) {
    var copie = OI.normaliserFacture(f);
    copie.modifieLe = new Date().toISOString();
    if (!copie.creeLe) copie.creeLe = copie.modifieLe;
    await Stockage.mettre('factures', copie);
    var i = etat.factures.findIndex(function (x) { return x.id === copie.id; });
    if (i >= 0) etat.factures[i] = copie; else etat.factures.push(copie);
    demanderPersistance();
    return copie;
  }

  // ---------------------------------------------------------------------------
  // Navigation
  // ---------------------------------------------------------------------------

  var VUES = ['tableau', 'factures', 'fiche', 'editeur', 'profil', 'sauvegarde'];

  function afficherVue(nom) {
    etat.vue = nom;
    VUES.forEach(function (v) { $('vue-' + v).hidden = v !== nom; });
    var onglet = (nom === 'fiche' || nom === 'editeur') ? 'factures' : nom;
    document.querySelectorAll('.onglets [role="tab"]').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.dataset.vue === onglet));
    });
    window.scrollTo(0, 0);
  }

  function aller(hash) {
    if (location.hash === hash) suivreAdresse(); else location.hash = hash;
  }

  function suivreAdresse() {
    if (etat.ignorerAdresse) { etat.ignorerAdresse = false; return; }
    if (etat.edition && etat.edition.modifie) {
      if (!window.confirm('Quitter sans enregistrer la facture ?')) {
        // On revient à l'adresse de départ sans quitter la saisie.
        if (location.hash !== etat.edition.adresse) { etat.ignorerAdresse = true; location.hash = etat.edition.adresse; }
        return;
      }
    }
    etat.edition = null;
    var h = location.hash.replace(/^#/, '');
    if (h.indexOf('facture/') === 0) {
      var id = decodeURIComponent(h.slice(8));
      if (trouver(id)) { rendreFiche(id); afficherVue('fiche'); return; }
      h = 'factures';
    }
    if (VUES.indexOf(h) < 0 || h === 'fiche' || h === 'editeur') h = 'tableau';
    if (h === 'tableau') rendreTableau();
    if (h === 'factures') rendreListe();
    if (h === 'profil') remplirProfil();
    if (h === 'sauvegarde') rendreInfoStockage();
    afficherVue(h);
  }

  // ---------------------------------------------------------------------------
  // Tableau de bord
  // ---------------------------------------------------------------------------

  function montantsParDevise(table, champ) {
    var codes = Object.keys(table).filter(function (c) { return (champ ? table[c][champ] : table[c]) > 0; });
    if (!codes.length) return '<div class="valeur">' + esc(montant(0, etat.profil.devise)) + '</div>';
    codes.sort(function (a, b) { return a === etat.profil.devise ? -1 : b === etat.profil.devise ? 1 : a.localeCompare(b); });
    return codes.map(function (c) {
      return '<div class="valeur">' + esc(montant(champ ? table[c][champ] : table[c], c)) + '</div>';
    }).join('');
  }

  function compte(table, champ) {
    return Object.keys(table).reduce(function (s, c) { return s + table[c][champ]; }, 0);
  }

  function pluriel(n, mot) { return n + ' ' + mot + (n > 1 ? 's' : ''); }

  function quand(jours) {
    if (jours < 0) return 'échéance dépassée';
    if (jours === 0) return "échéance aujourd'hui";
    if (jours === 1) return 'échéance demain';
    return 'échéance dans ' + jours + ' jours';
  }

  function elementCourt(item, texteSous) {
    var f = item.facture;
    var sorte = f.type === 'emise' ? 'À encaisser' : 'À payer';
    return '<li><a href="#facture/' + encodeURIComponent(f.id) + '"><span class="infos"><span class="nom">' + esc(nomTiers(f)) +
      '</span><span class="sous">' + esc(sorte + ' · ' + libelleNumero(f) + ' · ' + texteSous) + '</span></span>' +
      '<span class="montant">' + esc(montant(item.reste, f.devise)) + '</span></a></li>';
  }

  function rendreTableau() {
    var jour = OI.aujourdhui();
    var r = OI.resume(etat.factures, jour);
    var nbRetardE = compte(r.emises, 'nbRetard');
    var nbRetardR = compte(r.recues, 'nbRetard');
    var nbOuvE = etat.factures.filter(function (f) { return f.type === 'emise' && OI.estOuverte(f, jour); }).length;
    var nbOuvR = etat.factures.filter(function (f) { return f.type === 'recue' && OI.estOuverte(f, jour); }).length;

    $('chiffres').innerHTML =
      '<div class="chiffre' + (nbRetardE ? ' alerte' : '') + '"><div class="libelle">À encaisser (mes clients me doivent)</div>' +
        montantsParDevise(r.emises, 'reste') + '<div class="detail">' + esc(pluriel(nbOuvE, 'facture') + ' non réglée' + (nbOuvE > 1 ? 's' : '') +
        (nbRetardE ? ', dont ' + nbRetardE + ' en retard' : '')) + '</div></div>' +
      '<div class="chiffre' + (nbRetardR ? ' alerte' : '') + '"><div class="libelle">À payer (factures reçues)</div>' +
        montantsParDevise(r.recues, 'reste') + '<div class="detail">' + esc(pluriel(nbOuvR, 'facture') + ' à payer' +
        (nbRetardR ? ', dont ' + nbRetardR + ' en retard' : '')) + '</div></div>' +
      '<div class="chiffre"><div class="libelle">Facturé ce mois-ci</div>' + montantsParDevise(r.moisFacture) +
        '<div class="detail">Encaissé ce mois-ci : ' + esc(Object.keys(r.moisEncaisse).map(function (c) { return montant(r.moisEncaisse[c], c); }).join(' + ') || montant(0, etat.profil.devise)) + '</div></div>' +
      '<div class="chiffre"><div class="libelle">Payé ce mois-ci (factures reçues)</div>' + montantsParDevise(r.moisPaye) + '</div>';

    $('liste-retards').innerHTML = r.retards.length ? r.retards.map(function (it) {
      return elementCourt(it, 'en retard de ' + pluriel(it.jours, 'jour'));
    }).join('') : '<li><span class="rien">Rien en retard.</span></li>';

    $('liste-prochaines').innerHTML = r.prochaines.length ? r.prochaines.map(function (it) {
      return elementCourt(it, quand(it.jours));
    }).join('') : '<li><span class="rien">Aucune échéance proche.</span></li>';

    rendreGraphique();
    $('accueil').hidden = etat.factures.length > 0;
  }

  var MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

  function anneesConnues() {
    var annees = {};
    annees[OI.aujourdhui().slice(0, 4)] = true;
    etat.factures.forEach(function (f) { if (f.date) annees[f.date.slice(0, 4)] = true; });
    return Object.keys(annees).sort().reverse();
  }

  function remplirAnnees(select, avecToutes) {
    var actuelle = select.value;
    var annees = anneesConnues();
    select.innerHTML = (avecToutes ? '<option value="">Toutes</option>' : '') +
      annees.map(function (a) { return '<option value="' + a + '">' + a + '</option>'; }).join('');
    if (actuelle && (annees.indexOf(actuelle) >= 0 || (avecToutes && actuelle === ''))) select.value = actuelle;
    else if (!avecToutes) select.value = annees[0];
  }

  function rendreGraphique() {
    var choix = $('annee-graphique');
    remplirAnnees(choix, false);
    var annee = choix.value;
    var code = etat.profil.devise;
    var m = OI.parMois(etat.factures, annee, code);
    var max = Math.max.apply(null, m.emises.concat(m.recues).concat([1]));
    $('titre-mois').textContent = 'Par mois, en ' + OI.devise(code).nom.toLowerCase() + ' (' + OI.devise(code).symbole + ')';
    var html = '';
    for (var i = 0; i < 12; i++) {
      var he = Math.round(m.emises[i] / max * 100);
      var hr = Math.round(m.recues[i] / max * 100);
      html += '<div class="mois" title="' + esc(MOIS_COURTS[i] + ' ' + annee + ' : facturé ' + montant(m.emises[i], code) + ', reçu ' + montant(m.recues[i], code)) + '">' +
        '<div class="barres"><span class="barre emises" style="height:' + he + '%"></span><span class="barre recues" style="height:' + hr + '%"></span></div>' +
        '<span class="nom-mois">' + MOIS_COURTS[i] + '</span></div>';
    }
    $('graphique-mois').innerHTML = html;
    $('graphique-mois').setAttribute('aria-label', 'Factures émises et reçues par mois en ' + annee);
    if (!$('legende-graphique')) {
      var l = document.createElement('div');
      l.className = 'legende';
      l.id = 'legende-graphique';
      l.innerHTML = '<span class="l-emises">Factures émises</span><span class="l-recues">Factures reçues</span><span>Montants TTC, hors brouillons et factures annulées.</span>';
      $('graphique-mois').after(l);
    }
  }

  // ---------------------------------------------------------------------------
  // Liste des factures
  // ---------------------------------------------------------------------------

  function rendreListe() {
    remplirAnnees($('filtre-annee'), true);
    var jour = OI.aujourdhui();
    var liste = OI.filtrer(etat.factures, {
      type: $('filtre-type').value,
      statut: $('filtre-statut').value,
      annee: $('filtre-annee').value,
      texte: $('filtre-texte').value,
      jour: jour
    });
    var corps = $('table-factures').tBodies[0];
    corps.innerHTML = liste.map(function (f) {
      var c = OI.calculerFacture(f);
      var s = OI.statut(f, jour);
      var lien = '#facture/' + encodeURIComponent(f.id);
      return '<tr data-lien="' + esc(lien) + '">' +
        '<td class="gauche">' + esc(OI.formaterDate(f.date)) + '</td>' +
        '<td class="gauche"><a href="' + esc(lien) + '">' + esc(libelleNumero(f)) + '</a><span class="sorte">' + (f.type === 'emise' ? 'Émise' : 'Reçue') + '</span></td>' +
        '<td class="gauche nom">' + esc(nomTiers(f)) + (f.objet ? '<span class="sorte">' + esc(f.objet) + '</span>' : '') + '</td>' +
        '<td>' + esc(montant(c.totalTTC, f.devise)) + '</td>' +
        '<td>' + (s === 'annulee' || s === 'brouillon' ? '' : esc(montant(Math.max(c.reste, 0), f.devise))) + '</td>' +
        '<td class="gauche"><span class="pastille ' + s + '">' + esc(OI.libelleStatut(s, f.type)) + '</span></td></tr>';
    }).join('');
    $('factures-vide').hidden = liste.length > 0;
    $('table-factures').hidden = liste.length === 0;
    $('factures-vide').textContent = etat.factures.length ? 'Aucune facture ne correspond.' : "Aucune facture pour l'instant.";
    $('compte-factures').textContent = etat.factures.length ? pluriel(liste.length, 'facture') + ' sur ' + etat.factures.length : '';
  }

  // ---------------------------------------------------------------------------
  // Fiche d'une facture (aperçu papier + règlement)
  // ---------------------------------------------------------------------------

  function lignesTexte(valeurs) {
    return valeurs.filter(Boolean).map(function (v) { return '<p>' + esc(v) + '</p>'; }).join('');
  }

  function blocLettres(c, f) {
    if (f.type !== 'emise' || f.devise !== 'MGA' || f.annulee) return '';
    var choix = etat.profil.lettres;
    if (choix === 'aucune') return '';
    var html = '';
    var fr = OI.montantEnLettres(c.totalTTC, 'MGA', 'fr');
    var mg = OI.montantEnLettres(c.totalTTC, 'MGA', 'mg');
    if ((choix === 'fr' || choix === 'les-deux') && fr) html += '<p>Arrêtée la présente facture à la somme de : <strong>' + esc(fr) + '</strong>.</p>';
    if ((choix === 'mg' || choix === 'les-deux') && mg) html += '<p>En malagasy : <strong>' + esc(mg) + '</strong>.</p>';
    return html ? '<div class="lettres">' + html + '</div>' : '';
  }

  function papierHtml(f) {
    var p = etat.profil;
    var c = OI.calculerFacture(f);
    var s = OI.statut(f);
    var emise = f.type === 'emise';
    var avecRemise = f.lignes.some(function (l) { return l.remise; });
    var avecTva = c.tvaParTaux.length > 0;
    var html = '';

    var emetteur;
    var destinataire;
    if (emise) {
      emetteur = (p.logo ? '<img class="logo" src="' + esc(p.logo) + '" alt="">' : '') +
        '<p class="nom">' + esc(p.nom || 'Votre nom (à remplir dans Mon profil)') + '</p>' +
        lignesTexte([p.activite].concat(p.adresse.split('\n')).concat([p.telephone, p.email,
          p.nif ? 'NIF : ' + p.nif : '', p.stat ? 'STAT : ' + p.stat : '']));
      destinataire = '<div class="etiquette">Facturé à</div><p class="nom">' + esc(nomTiers(f)) + '</p>' +
        lignesTexte(f.tiers.adresse.split('\n').concat([f.tiers.telephone, f.tiers.email,
          f.tiers.nif ? 'NIF : ' + f.tiers.nif : '', f.tiers.stat ? 'STAT : ' + f.tiers.stat : '']));
    } else {
      emetteur = '<div class="etiquette">Fournisseur</div><p class="nom">' + esc(nomTiers(f)) + '</p>' +
        lignesTexte(f.tiers.adresse.split('\n').concat([f.tiers.telephone, f.tiers.email,
          f.tiers.nif ? 'NIF : ' + f.tiers.nif : '', f.tiers.stat ? 'STAT : ' + f.tiers.stat : '']));
      destinataire = p.nom ? '<div class="etiquette">Reçue par</div><p class="nom">' + esc(p.nom) + '</p>' : '';
    }

    var tampon = '';
    if (s === 'brouillon') tampon = '<span class="filigrane">Brouillon</span>';
    else if (s === 'annulee') tampon = '<span class="filigrane">Annulée</span>';
    else if (s === 'payee') tampon = '<span class="filigrane paye">' + (emise ? 'Acquittée' : 'Payée') + '</span>';

    html += '<div class="haut"><div class="emetteur">' + emetteur + '</div>' +
      '<div class="titre-doc"><h2>' + (emise ? 'Facture' : 'Facture reçue') + '</h2>' +
      (f.numero ? '<p>N° <strong>' + esc(f.numero) + '</strong></p>' : '') +
      '<p>Date : ' + esc(OI.formaterDate(f.date)) + '</p>' +
      (f.echeance ? '<p>Échéance : ' + esc(OI.formaterDate(f.echeance)) + '</p>' : '') +
      (f.categorie ? '<p>Catégorie : ' + esc(f.categorie) + '</p>' : '') + tampon + '</div></div>';

    if (destinataire) html += '<div class="destinataire">' + destinataire + '</div>';
    if (f.objet) html += '<p class="objet"><strong>Objet :</strong> ' + esc(f.objet) + '</p>';

    var prixLibelle = f.prixTTC ? 'Prix unit. TTC' : (avecTva ? 'Prix unit. HT' : 'Prix unitaire');
    html += '<table><thead><tr><th class="gauche">Désignation</th><th>Qté</th><th>' + prixLibelle + '</th>' +
      (avecRemise ? '<th>Remise</th>' : '') + (avecTva ? '<th>TVA</th>' : '') +
      '<th>' + (f.prixTTC ? 'Montant TTC' : (avecTva ? 'Montant HT' : 'Montant')) + '</th></tr></thead><tbody>';
    c.lignes.forEach(function (l) {
      if (!l.designation.trim() && !l.prixUnitaire) return;
      html += '<tr><td class="designation">' + esc(l.designation) + '</td><td>' + esc(OI.formaterNombre(l.quantite)) + '</td>' +
        '<td>' + esc(montant(l.prixUnitaire, f.devise)) + '</td>' +
        (avecRemise ? '<td>' + (l.remise ? esc(OI.formaterNombre(l.remise)) + ' %' : '') + '</td>' : '') +
        (avecTva ? '<td>' + esc(OI.formaterNombre(l.tva)) + ' %</td>' : '') +
        '<td>' + esc(montant(l.montant, f.devise)) + '</td></tr>';
    });
    html += '</tbody></table>';

    var tot = '';
    if (avecTva) {
      tot += '<tr><td>Total HT</td><td>' + esc(montant(c.totalHT, f.devise)) + '</td></tr>';
      c.tvaParTaux.forEach(function (t) {
        tot += '<tr><td>TVA ' + esc(OI.formaterNombre(t.taux)) + ' % sur ' + esc(montant(t.base, f.devise)) + '</td><td>' + esc(montant(t.montant, f.devise)) + '</td></tr>';
      });
      tot += '<tr class="ttc"><td>Total TTC</td><td>' + esc(montant(c.totalTTC, f.devise)) + '</td></tr>';
    } else {
      tot += '<tr class="ttc"><td>Total' + (emise && p.tva === 0 ? ' (TVA non applicable)' : '') + '</td><td>' + esc(montant(c.totalTTC, f.devise)) + '</td></tr>';
    }
    if (c.paye > 0 && s !== 'annulee') {
      tot += '<tr><td>Déjà réglé</td><td>' + esc(montant(c.paye, f.devise)) + '</td></tr>';
      tot += '<tr class="' + (c.reste > 0 ? 'reste' : '') + '"><td>Reste à régler</td><td>' + esc(montant(Math.max(c.reste, 0), f.devise)) + '</td></tr>';
    }
    html += '<div class="bas"><table class="totaux-papier"><tbody>' + tot + '</tbody></table></div>';
    html += blocLettres(c, f);

    if (f.conditions) html += '<div class="conditions"><h3>Conditions</h3>' + esc(f.conditions) + '</div>';
    if (emise && p.paiement) html += '<div class="paiement-info"><h3>Règlement</h3>' + esc(p.paiement) + '</div>';
    if (f.notes) html += '<div class="notes-perso"><strong>Note pour vous (non imprimée) :</strong>\n' + esc(f.notes) + '</div>';
    if (emise) html += '<div class="pied-papier">' + esc([p.nom, p.nif ? 'NIF ' + p.nif : '', p.stat ? 'STAT ' + p.stat : ''].filter(Boolean).join(' · ')) + '</div>';
    return html;
  }

  function rendreFiche(id) {
    var f = trouver(id);
    if (!f) return;
    etat.courante = id;
    var c = OI.calculerFacture(f);
    var s = OI.statut(f);
    var emise = f.type === 'emise';

    $('titre-fiche').textContent = (emise ? 'Facture ' : 'Facture reçue ') + libelleNumero(f);
    $('papier').innerHTML = papierHtml(f);
    $('fiche-annuler').textContent = f.annulee ? 'Rétablir la facture' : 'Marquer comme annulée';

    // Règlement
    var texteEtat;
    if (s === 'annulee') texteEtat = 'Facture annulée.';
    else if (s === 'brouillon') texteEtat = 'Brouillon : pas encore compté.';
    else if (c.reste <= 0) texteEtat = (emise ? 'Entièrement encaissée' : 'Entièrement payée') + (c.reste < 0 ? ' (trop-perçu de ' + montant(-c.reste, f.devise) + ')' : '') + '.';
    else texteEtat = 'Reste ' + montant(c.reste, f.devise) + (emise ? ' à encaisser' : ' à payer') +
      (s === 'en-retard' ? ', en retard de ' + pluriel(OI.joursEntre(f.echeance, OI.aujourdhui()), 'jour') : (f.echeance ? ', ' + quand(OI.joursEntre(OI.aujourdhui(), f.echeance)) : '')) + '.';
    $('etat-reglement').textContent = texteEtat;
    $('etat-reglement').className = 'etat-reglement' + (s === 'en-retard' ? ' erreur' : '');

    $('liste-paiements').innerHTML = f.paiements.map(function (pmt) {
      return '<li><span>' + esc(montant(pmt.montant, f.devise)) + '<span class="sous">' +
        esc([OI.formaterDate(pmt.date), pmt.mode, pmt.reference].filter(Boolean).join(' · ')) + '</span></span>' +
        '<button type="button" data-retirer-paiement="' + esc(pmt.id) + '" aria-label="Retirer ce paiement">Retirer</button></li>';
    }).join('');

    var peutPayer = s !== 'annulee' && c.reste > 0;
    $('form-paiement').hidden = !peutPayer;
    if (peutPayer) {
      $('titre-paiement').textContent = emise ? 'Enregistrer un paiement reçu' : 'Enregistrer un paiement fait';
      $('paiement-date').value = OI.aujourdhui();
      $('paiement-montant').value = OI.formaterNombre(c.reste);
      $('paiement-reference').value = '';
      $('erreur-paiement').textContent = '';
    }

    // Relance
    var relance = emise && (s === 'en-retard' || s === 'a-regler' || s === 'partielle');
    $('bloc-relance').hidden = !relance;
    if (relance) {
      var txt = OI.texteRelance(f, etat.profil);
      $('texte-relance').value = txt;
      majLienEmail();
      message($('message-relance'), '');
    }

    rendrePiecesFiche(f);
  }

  function majLienEmail() {
    var f = trouver(etat.courante);
    if (!f) return;
    var sujet = 'Facture n° ' + f.numero + ' : rappel';
    $('relance-email').href = 'mailto:' + encodeURIComponent(f.tiers.email || '').replace(/%40/g, '@') +
      '?subject=' + encodeURIComponent(sujet) + '&body=' + encodeURIComponent($('texte-relance').value);
  }

  async function rendrePiecesFiche(f) {
    var liste = $('pieces-fiche');
    $('bloc-pieces-fiche').hidden = !f.pieces.length;
    liste.innerHTML = '';
    for (var i = 0; i < f.pieces.length; i++) {
      var piece = await Stockage.lire('pieces', f.pieces[i]);
      if (!piece) continue;
      liste.insertAdjacentHTML('beforeend', '<li><span class="nom-piece">' + esc(piece.nom) + ' <span class="aide">(' + formaterTaille(piece.taille || 0) + ')</span></span>' +
        '<span class="boutons"><button type="button" data-ouvrir-piece="' + esc(piece.id) + '">Ouvrir</button>' +
        '<button type="button" data-telecharger-piece="' + esc(piece.id) + '">Télécharger</button></span></li>');
    }
  }

  async function ouvrirPiece(id, telechargerSeulement) {
    var piece = await Stockage.lire('pieces', id);
    if (!piece) return;
    var blob = blobDePiece(piece);
    // Seuls les images et les PDF s'ouvrent dans un onglet ; le reste est téléchargé.
    var affichable = /^image\/(png|jpeg|webp|gif)$|^application\/pdf$/.test(piece.type || '');
    if (telechargerSeulement || !affichable) { telecharger(blob, piece.nom); return; }
    var url = URL.createObjectURL(blob);
    var fenetre = window.open(url, '_blank');
    if (fenetre) fenetre.opener = null; else telecharger(blob, piece.nom);
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  // ---------------------------------------------------------------------------
  // Saisie d'une facture
  // ---------------------------------------------------------------------------

  function ouvrirEditeur(facture, nouvelle) {
    etat.edition = { facture: OI.normaliserFacture(facture), nouvelle: nouvelle, ajoutees: [], retirees: [], modifie: false, adresse: location.hash };
    var f = etat.edition.facture;
    var emise = f.type === 'emise';

    $('titre-editeur').textContent = nouvelle ? (emise ? 'Nouvelle facture à envoyer' : 'Nouvelle facture reçue') :
      (emise ? 'Modifier la facture ' + libelleNumero(f) : 'Modifier la facture reçue');
    $('champ-numero').firstChild.textContent = emise ? 'Numéro ' : 'Numéro de la facture (facultatif) ';
    $('titre-tiers').textContent = emise ? 'Client' : 'Fournisseur';
    $('champ-conditions').hidden = !emise;
    $('raccourcis-echeance').hidden = false;

    $('f-numero').value = f.numero;
    $('f-date').value = f.date;
    $('f-echeance').value = f.echeance;
    $('f-devise').value = f.devise;
    $('f-objet').value = f.objet;
    $('f-categorie').value = f.categorie;
    $('f-prix-ttc').checked = f.prixTTC;
    $('f-conditions').value = f.conditions;
    $('f-notes').value = f.notes;
    $('f-brouillon').checked = f.brouillon;
    ['nom', 'telephone', 'email', 'adresse', 'nif', 'stat'].forEach(function (k) { $('t-' + k).value = f.tiers[k]; });

    $('liste-tiers').innerHTML = OI.tiersConnus(etat.factures, f.type).map(function (t) {
      return '<option value="' + esc(t.nom) + '"></option>';
    }).join('');
    var categories = {};
    (emise ? [] : OI.CATEGORIES_RECUES).forEach(function (c) { categories[c] = true; });
    etat.factures.forEach(function (x) { if (x.type === f.type && x.categorie) categories[x.categorie] = true; });
    $('liste-categories').innerHTML = Object.keys(categories).sort(function (a, b) { return a.localeCompare(b, 'fr'); })
      .map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join('');

    var corps = $('table-lignes').tBodies[0];
    corps.innerHTML = '';
    (f.lignes.length ? f.lignes : [{ quantite: 1, prixUnitaire: 0, remise: 0, tva: emise ? etat.profil.tva : 0 }]).forEach(function (l) { ajouterLigne(l); });
    $('erreurs-facture').innerHTML = '';
    rendrePiecesEditeur();
    majTotaux();
    afficherVue('editeur');
    setTimeout(function () { (nouvelle ? $('t-nom') : $('f-numero')).focus(); }, 0);
  }

  function nombreSaisi(n) {
    return n === 0 ? '' : OI.formaterNombre(n);
  }

  function ajouterLigne(l) {
    l = l || { quantite: 1, prixUnitaire: 0, remise: 0, tva: etat.edition && etat.edition.facture.type === 'emise' ? etat.profil.tva : 0 };
    var tr = document.createElement('tr');
    tr.innerHTML =
      '<td class="designation"><textarea rows="1" aria-label="Désignation" data-champ="designation"></textarea></td>' +
      '<td><input type="text" inputmode="decimal" aria-label="Quantité" data-champ="quantite" autocomplete="off"></td>' +
      '<td><input type="text" inputmode="decimal" aria-label="Prix unitaire" data-champ="prixUnitaire" autocomplete="off"></td>' +
      '<td><input type="text" inputmode="decimal" aria-label="Remise en %" data-champ="remise" autocomplete="off" placeholder="0"></td>' +
      '<td><input type="text" inputmode="decimal" aria-label="TVA en %" data-champ="tva" autocomplete="off" placeholder="0"></td>' +
      '<td class="montant"></td>' +
      '<td><button type="button" class="retirer" aria-label="Retirer la ligne">✕</button></td>';
    tr.querySelector('[data-champ="designation"]').value = l.designation || '';
    tr.querySelector('[data-champ="quantite"]').value = l.quantite === undefined ? '1' : OI.formaterNombre(l.quantite);
    tr.querySelector('[data-champ="prixUnitaire"]').value = nombreSaisi(l.prixUnitaire || 0);
    tr.querySelector('[data-champ="remise"]').value = nombreSaisi(l.remise || 0);
    tr.querySelector('[data-champ="tva"]').value = nombreSaisi(l.tva || 0);
    $('table-lignes').tBodies[0].appendChild(tr);
    return tr;
  }

  function lireLignes() {
    return Array.prototype.map.call($('table-lignes').tBodies[0].rows, function (tr) {
      var l = {};
      tr.querySelectorAll('[data-champ]').forEach(function (el) {
        var v = el.value;
        l[el.dataset.champ] = el.dataset.champ === 'designation' ? v : (v.trim() === '' ? (el.dataset.champ === 'quantite' ? '1' : '0') : v);
      });
      return l;
    });
  }

  function lireFormulaire() {
    var base = etat.edition.facture;
    var tiers = {};
    ['nom', 'telephone', 'email', 'adresse', 'nif', 'stat'].forEach(function (k) { tiers[k] = $('t-' + k).value; });
    return Object.assign({}, base, {
      numero: $('f-numero').value,
      date: $('f-date').value,
      echeance: $('f-echeance').value,
      devise: $('f-devise').value,
      objet: $('f-objet').value,
      categorie: $('f-categorie').value,
      prixTTC: $('f-prix-ttc').checked,
      conditions: $('f-conditions').value,
      notes: $('f-notes').value,
      brouillon: $('f-brouillon').checked,
      tiers: tiers,
      lignes: lireLignes()
    });
  }

  function majTotaux() {
    if (!etat.edition) return;
    var brute = lireFormulaire();
    var f = OI.normaliserFacture(brute);
    var c = OI.calculerFacture(f);
    var rangs = $('table-lignes').tBodies[0].rows;
    c.lignes.forEach(function (l, i) {
      var source = brute.lignes[i];
      var lisible = !isNaN(OI.lireNombre(source.quantite)) && !isNaN(OI.lireNombre(source.prixUnitaire));
      rangs[i].querySelector('.montant').textContent = lisible ? montant(l.montant, f.devise) : '?';
    });
    $('entete-prix').textContent = f.prixTTC ? 'Prix unitaire TTC' : 'Prix unitaire HT';
    var html = '';
    if (c.tvaParTaux.length) {
      html += '<dt>Total HT</dt><dd>' + esc(montant(c.totalHT, f.devise)) + '</dd>';
      c.tvaParTaux.forEach(function (t) {
        html += '<dt>TVA ' + esc(OI.formaterNombre(t.taux)) + ' %</dt><dd>' + esc(montant(t.montant, f.devise)) + '</dd>';
      });
      html += '<dt class="ttc">Total TTC</dt><dd class="ttc">' + esc(montant(c.totalTTC, f.devise)) + '</dd>';
    } else {
      html += '<dt class="ttc">Total</dt><dd class="ttc">' + esc(montant(c.totalTTC, f.devise)) + '</dd>';
    }
    if (c.paye > 0) html += '<dt>Déjà réglé</dt><dd>' + esc(montant(c.paye, f.devise)) + '</dd>';
    var lettres = f.type === 'emise' && etat.profil.lettres !== 'aucune' ? OI.montantEnLettres(c.totalTTC, f.devise, etat.profil.lettres === 'mg' ? 'mg' : 'fr') : '';
    if (lettres) html += '<dt>En lettres</dt><dd class="aide">' + esc(lettres) + '</dd>';
    $('totaux-editeur').innerHTML = html;
  }

  function remplirTiers() {
    var nom = $('t-nom').value.trim().toLowerCase();
    if (!nom || !etat.edition) return;
    var t = OI.tiersConnus(etat.factures, etat.edition.facture.type).filter(function (x) { return x.nom.toLowerCase() === nom; })[0];
    if (!t) return;
    ['telephone', 'email', 'adresse', 'nif', 'stat'].forEach(function (k) {
      if (!$('t-' + k).value.trim()) $('t-' + k).value = t[k];
    });
  }

  async function rendrePiecesEditeur() {
    var ed = etat.edition;
    var liste = $('pieces-editeur');
    var html = '';
    for (var i = 0; i < ed.facture.pieces.length; i++) {
      var id = ed.facture.pieces[i];
      if (ed.retirees.indexOf(id) >= 0) continue;
      var p = await Stockage.lire('pieces', id);
      if (p) html += '<li><span class="nom-piece">' + esc(p.nom) + ' <span class="aide">(' + formaterTaille(p.taille || 0) + ')</span></span>' +
        '<span class="boutons"><button type="button" data-retirer-piece="' + esc(id) + '">Retirer</button></span></li>';
    }
    ed.ajoutees.forEach(function (p) {
      html += '<li><span class="nom-piece">' + esc(p.nom) + ' <span class="aide">(' + formaterTaille(p.taille) + ', à enregistrer)</span></span>' +
        '<span class="boutons"><button type="button" data-retirer-piece="' + esc(p.id) + '">Retirer</button></span></li>';
    });
    if (etat.edition === ed) liste.innerHTML = html;
  }

  async function enregistrerEdition(e) {
    e.preventDefault();
    var ed = etat.edition;
    if (!ed) return;
    var brute = lireFormulaire();
    // Les lignes complètement vides sont ignorées.
    brute.lignes = brute.lignes.filter(function (l) { return l.designation.trim() || OI.lireNombre(l.prixUnitaire); });
    var erreurs = OI.validerFacture(brute, etat.factures);
    if (erreurs.length) {
      $('erreurs-facture').innerHTML = erreurs.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('');
      return;
    }
    var f = OI.normaliserFacture(brute);
    try {
      for (var i = 0; i < ed.ajoutees.length; i++) {
        var p = ed.ajoutees[i];
        var donnees = await lireFichier(p.fichier, 'octets');
        await Stockage.mettre('pieces', { id: p.id, factureId: f.id, nom: p.nom, type: p.type, taille: donnees.byteLength, donnees: donnees });
        f.pieces.push(p.id);
      }
      f.pieces = f.pieces.filter(function (id) { return ed.retirees.indexOf(id) < 0; });
      var sauvee = await enregistrerFacture(f);
      for (var j = 0; j < ed.retirees.length; j++) await Stockage.supprimer('pieces', ed.retirees[j]);
      etat.edition = null;
      aller('#facture/' + encodeURIComponent(sauvee.id));
    } catch (err) {
      $('erreurs-facture').innerHTML = '<li>' + esc("L'enregistrement a échoué : " + (err && err.message ? err.message : err) +
        ". L'espace de stockage est peut-être plein.") + '</li>';
    }
  }

  function annulerEdition() {
    if (etat.edition && etat.edition.modifie && !window.confirm('Quitter sans enregistrer la facture ?')) return;
    var ed = etat.edition;
    etat.edition = null;
    if (ed && !ed.nouvelle) aller('#facture/' + encodeURIComponent(ed.facture.id));
    else aller('#factures');
  }

  function nouvelle(type) {
    ouvrirEditeur(OI.nouvelleFacture(type, etat.profil, etat.factures), true);
  }

  // ---------------------------------------------------------------------------
  // Actions de la fiche
  // ---------------------------------------------------------------------------

  async function enregistrerPaiement(e) {
    e.preventDefault();
    var f = trouver(etat.courante);
    if (!f) return;
    var m = OI.lireNombre($('paiement-montant').value);
    try {
      var maj = OI.ajouterPaiement(f, {
        date: $('paiement-date').value,
        montant: m,
        mode: $('paiement-mode').value,
        reference: $('paiement-reference').value
      });
      await enregistrerFacture(maj);
      rendreFiche(f.id);
    } catch (err) {
      $('erreur-paiement').textContent = isNaN(m) ? 'Montant illisible.' : err.message;
    }
  }

  async function toutRegler() {
    var f = trouver(etat.courante);
    if (!f) return;
    $('paiement-montant').value = OI.formaterNombre(OI.calculerFacture(f).reste);
    if (!$('paiement-date').value) $('paiement-date').value = OI.aujourdhui();
    await enregistrerPaiement({ preventDefault: function () {} });
  }

  async function retirerPaiement(idPaiement) {
    var f = trouver(etat.courante);
    if (!f || !window.confirm('Retirer ce paiement ?')) return;
    await enregistrerFacture(OI.retirerPaiement(f, idPaiement));
    rendreFiche(f.id);
  }

  async function basculerAnnulation() {
    var f = trouver(etat.courante);
    if (!f) return;
    if (!f.annulee && !window.confirm('Marquer cette facture comme annulée ? Elle ne comptera plus dans les totaux, mais reste dans la liste.')) return;
    var maj = OI.normaliserFacture(f);
    maj.annulee = !f.annulee;
    await enregistrerFacture(maj);
    rendreFiche(f.id);
  }

  async function supprimerCourante() {
    var f = trouver(etat.courante);
    if (!f) return;
    var nom = f.type === 'emise' ? 'la facture ' + libelleNumero(f) : 'la facture reçue de ' + nomTiers(f);
    if (!window.confirm('Supprimer définitivement ' + nom + ' et ses pièces jointes ?')) return;
    for (var i = 0; i < f.pieces.length; i++) await Stockage.supprimer('pieces', f.pieces[i]);
    await Stockage.supprimer('factures', f.id);
    etat.factures = etat.factures.filter(function (x) { return x.id !== f.id; });
    etat.courante = null;
    aller('#factures');
  }

  function imprimer() {
    var f = trouver(etat.courante);
    if (!f) return;
    var titre = document.title;
    document.title = OI.nomDeFichier((f.type === 'emise' ? 'Facture ' : 'Facture reçue ') + (f.numero || OI.formaterDate(f.date).replace(/\//g, '-')) + ' ' + nomTiers(f));
    var remettre = function () { document.title = titre; window.removeEventListener('afterprint', remettre); };
    window.addEventListener('afterprint', remettre);
    window.print();
    setTimeout(remettre, 1000);
  }

  async function copierRelance() {
    var txt = $('texte-relance').value;
    try {
      await navigator.clipboard.writeText(txt);
      message($('message-relance'), 'Message copié.', 'ok');
    } catch (e) {
      $('texte-relance').select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      message($('message-relance'), ok ? 'Message copié.' : 'Sélectionnez le texte et copiez-le.', ok ? 'ok' : '');
    }
  }

  // ---------------------------------------------------------------------------
  // Profil
  // ---------------------------------------------------------------------------

  var CHAMPS_PROFIL = ['nom', 'activite', 'adresse', 'telephone', 'email', 'nif', 'stat', 'paiement', 'mentions', 'devise', 'tva', 'delai', 'lettres'];

  function remplirProfil() {
    var p = etat.profil;
    CHAMPS_PROFIL.forEach(function (k) { $('p-' + k).value = p[k]; });
    if (['0', '20'].indexOf(String(p.tva)) < 0) {
      $('p-tva').insertAdjacentHTML('beforeend', '<option value="' + esc(p.tva) + '">' + esc(OI.formaterNombre(p.tva)) + ' %</option>');
      $('p-tva').value = String(p.tva);
    }
    $('p-modele').value = p.modeleNumero;
    majApercuLogo(p.logo);
    message($('message-profil'), '');
  }

  var logoEnCours = null;

  function majApercuLogo(logo) {
    logoEnCours = logo || '';
    $('apercu-logo').hidden = !logoEnCours;
    $('p-logo-retirer').hidden = !logoEnCours;
    if (logoEnCours) $('apercu-logo').src = logoEnCours; else $('apercu-logo').removeAttribute('src');
  }

  async function chargerLogo(fichier) {
    if (!fichier) return;
    if (fichier.type === 'image/svg+xml') {
      if (fichier.size > 200000) { message($('message-profil'), 'Ce logo SVG est trop lourd (200 Ko au plus).', 'erreur'); return; }
      majApercuLogo(await lireFichier(fichier, 'url'));
      return;
    }
    try {
      var img = await createImageBitmap(fichier);
      var echelle = Math.min(1, 600 / img.width, 240 / img.height);
      var toile = document.createElement('canvas');
      toile.width = Math.max(1, Math.round(img.width * echelle));
      toile.height = Math.max(1, Math.round(img.height * echelle));
      toile.getContext('2d').drawImage(img, 0, 0, toile.width, toile.height);
      majApercuLogo(toile.toDataURL('image/png'));
      message($('message-profil'), 'Logo prêt. Pensez à enregistrer le profil.');
    } catch (e) {
      message($('message-profil'), 'Cette image ne peut pas être lue. Essayez un PNG ou un JPG.', 'erreur');
    }
  }

  async function enregistrerProfil(e) {
    e.preventDefault();
    var brut = {};
    CHAMPS_PROFIL.forEach(function (k) { brut[k] = $('p-' + k).value; });
    brut.modeleNumero = $('p-modele').value.trim();
    brut.logo = logoEnCours;
    var p = OI.normaliserProfil(brut);
    try {
      await Stockage.mettre('reglages', { cle: 'profil', valeur: p });
      etat.profil = p;
      demanderPersistance();
      message($('message-profil'), 'Profil enregistré. Exemple de prochain numéro : ' + OI.prochainNumero(etat.factures, p.modeleNumero) + '.', 'ok');
    } catch (err) {
      message($('message-profil'), "L'enregistrement a échoué : " + err.message, 'erreur');
    }
  }

  // ---------------------------------------------------------------------------
  // Sauvegarde, export, effacement
  // ---------------------------------------------------------------------------

  async function sauvegarder() {
    var m = $('message-sauvegarde');
    message(m, 'Préparation de la sauvegarde…');
    try {
      var pieces = await Stockage.tout('pieces');
      var encodees = [];
      for (var i = 0; i < pieces.length; i++) {
        encodees.push({ id: pieces[i].id, factureId: pieces[i].factureId, nom: pieces[i].nom, type: pieces[i].type, donnees: octetsEnBase64(pieces[i].donnees) });
      }
      var s = OI.creerSauvegarde(etat.profil, etat.factures, encodees);
      var blob = new Blob([JSON.stringify(s, null, 1)], { type: 'application/json' });
      telecharger(blob, 'openinvoice-sauvegarde-' + OI.aujourdhui() + '.json');
      message(m, 'Sauvegarde téléchargée : ' + pluriel(etat.factures.length, 'facture') + ', ' +
        pieces.length + (pieces.length > 1 ? ' pièces jointes' : ' pièce jointe') + ' (' + formaterTaille(blob.size) + ').', 'ok');
    } catch (err) {
      message(m, 'La sauvegarde a échoué : ' + err.message, 'erreur');
    }
  }

  async function restaurer(fichier) {
    var m = $('message-sauvegarde');
    if (!fichier) return;
    try {
      var lu = OI.lireSauvegarde(await lireFichier(fichier, 'texte'));
      var r = OI.fusionner(etat.factures, lu.factures);
      var aEcrire = r.factures.filter(function (f) { return etat.factures.indexOf(f) < 0; });
      for (var i = 0; i < lu.pieces.length; i++) {
        var p = lu.pieces[i];
        if (await Stockage.lire('pieces', p.id)) continue;
        var octets = base64EnOctets(p.donnees);
        await Stockage.mettre('pieces', { id: p.id, factureId: p.factureId, nom: p.nom, type: p.type, taille: octets.byteLength, donnees: octets });
      }
      for (var j = 0; j < aEcrire.length; j++) await Stockage.mettre('factures', aEcrire[j]);
      etat.factures = r.factures;
      var profilChange = false;
      if (lu.profil && (!etat.profil.nom || (lu.profil.nom !== etat.profil.nom &&
          window.confirm('Remplacer votre profil actuel par celui de la sauvegarde (' + (lu.profil.nom || 'sans nom') + ') ?')))) {
        etat.profil = lu.profil;
        await Stockage.mettre('reglages', { cle: 'profil', valeur: lu.profil });
        profilChange = true;
      }
      message(m, 'Restauration faite : ' + r.ajoutees + (r.ajoutees > 1 ? ' factures ajoutées' : ' facture ajoutée') +
        ', ' + r.remplacees + (r.remplacees > 1 ? ' mises' : ' mise') + ' à jour' + (profilChange ? ', profil repris' : '') + '.', 'ok');
      rendreInfoStockage();
    } catch (err) {
      message(m, err.message, 'erreur');
    }
  }

  function exporterCsv() {
    var csv = '\uFEFF' + OI.versCsv(etat.factures);
    telecharger(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'openinvoice-factures-' + OI.aujourdhui() + '.csv');
  }

  async function toutEffacer() {
    if (!window.confirm('Effacer toutes les factures, les pièces jointes et le profil de cet appareil ? Cette action est définitive.')) return;
    await Stockage.vider('factures');
    await Stockage.vider('pieces');
    await Stockage.vider('reglages');
    etat.factures = [];
    etat.profil = OI.profilParDefaut();
    message($('message-sauvegarde'), 'Toutes les données ont été effacées.', 'ok');
    rendreInfoStockage();
  }

  async function rendreInfoStockage() {
    var el = $('info-stockage');
    var morceaux = [pluriel(etat.factures.length, 'facture') + ' sur cet appareil.'];
    try {
      if (navigator.storage && navigator.storage.estimate) {
        var est = await navigator.storage.estimate();
        if (est && est.usage !== undefined) morceaux.push('Espace utilisé : ' + formaterTaille(est.usage) + '.');
      }
      if (navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()) {
        morceaux.push('Le navigateur garde ces données même quand il fait de la place.');
      }
    } catch (e) { /* facultatif */ }
    el.textContent = morceaux.join(' ');
  }

  // ---------------------------------------------------------------------------
  // Branchements
  // ---------------------------------------------------------------------------

  function brancher() {
    document.querySelectorAll('.onglets [role="tab"]').forEach(function (b) {
      b.addEventListener('click', function () { aller('#' + b.dataset.vue); });
    });
    document.addEventListener('click', function (e) {
      var cible = e.target.closest('[data-nouvelle], [data-aller], [data-retour], [data-annuler-edition], [data-retirer-paiement], [data-ouvrir-piece], [data-telecharger-piece], [data-retirer-piece], tr[data-lien]');
      if (!cible) return;
      if (cible.dataset.nouvelle) nouvelle(cible.dataset.nouvelle);
      else if (cible.dataset.aller) { e.preventDefault(); aller('#' + cible.dataset.aller); }
      else if (cible.hasAttribute('data-retour')) aller('#factures');
      else if (cible.hasAttribute('data-annuler-edition')) annulerEdition();
      else if (cible.dataset.retirerPaiement) retirerPaiement(cible.dataset.retirerPaiement);
      else if (cible.dataset.ouvrirPiece) ouvrirPiece(cible.dataset.ouvrirPiece, false);
      else if (cible.dataset.telechargerPiece) ouvrirPiece(cible.dataset.telechargerPiece, true);
      else if (cible.dataset.retirerPiece) {
        var ed = etat.edition;
        var id = cible.dataset.retirerPiece;
        var avant = ed.ajoutees.length;
        ed.ajoutees = ed.ajoutees.filter(function (p) { return p.id !== id; });
        if (ed.ajoutees.length === avant) ed.retirees.push(id);
        ed.modifie = true;
        rendrePiecesEditeur();
      } else if (cible.dataset.lien && !e.target.closest('a')) aller(cible.dataset.lien);
    });

    window.addEventListener('hashchange', suivreAdresse);

    // Tableau de bord
    $('annee-graphique').addEventListener('change', rendreGraphique);

    // Liste
    ['filtre-type', 'filtre-statut', 'filtre-annee'].forEach(function (id) { $(id).addEventListener('change', rendreListe); });
    $('filtre-texte').addEventListener('input', rendreListe);

    // Éditeur
    var form = $('form-facture');
    form.addEventListener('submit', enregistrerEdition);
    form.addEventListener('input', function (e) {
      if (!etat.edition) return;
      etat.edition.modifie = true;
      if (e.target.id === 't-nom') remplirTiers();
      majTotaux();
    });
    form.addEventListener('change', function (e) {
      if (!etat.edition) return;
      etat.edition.modifie = true;
      if (e.target.id === 't-nom') remplirTiers();
      majTotaux();
    });
    $('ajouter-ligne').addEventListener('click', function () {
      var tr = ajouterLigne();
      etat.edition.modifie = true;
      majTotaux();
      tr.querySelector('textarea').focus();
    });
    $('table-lignes').addEventListener('click', function (e) {
      var b = e.target.closest('button.retirer');
      if (!b) return;
      var corps = $('table-lignes').tBodies[0];
      if (corps.rows.length === 1) ajouterLigne();
      b.closest('tr').remove();
      etat.edition.modifie = true;
      majTotaux();
    });
    $('raccourcis-echeance').addEventListener('click', function (e) {
      var b = e.target.closest('[data-delai]');
      if (!b) return;
      var date = $('f-date').value || OI.aujourdhui();
      $('f-echeance').value = b.dataset.delai === '' ? '' : OI.ajouterJours(date, Number(b.dataset.delai));
      etat.edition.modifie = true;
    });
    $('entree-pieces').addEventListener('change', function (e) {
      var ed = etat.edition;
      var refusees = [];
      Array.prototype.forEach.call(e.target.files || [], function (fichier) {
        if (fichier.size > TAILLE_MAX_PIECE) { refusees.push(fichier.name); return; }
        ed.ajoutees.push({ id: OI.nouvelId('p'), nom: fichier.name || 'piece', type: fichier.type, taille: fichier.size, fichier: fichier });
      });
      e.target.value = '';
      ed.modifie = true;
      $('erreurs-facture').innerHTML = refusees.length ? '<li>' + esc('Trop lourd (10 Mo au plus) : ' + refusees.join(', ')) + '</li>' : '';
      rendrePiecesEditeur();
    });

    // Fiche
    $('fiche-modifier').addEventListener('click', function () { var f = trouver(etat.courante); if (f) ouvrirEditeur(f, false); });
    $('fiche-dupliquer').addEventListener('click', function () {
      var f = trouver(etat.courante);
      if (f) ouvrirEditeur(OI.dupliquer(f, etat.profil, etat.factures), true);
    });
    $('fiche-imprimer').addEventListener('click', imprimer);
    $('fiche-annuler').addEventListener('click', basculerAnnulation);
    $('fiche-supprimer').addEventListener('click', supprimerCourante);
    $('form-paiement').addEventListener('submit', enregistrerPaiement);
    $('paiement-solde').addEventListener('click', toutRegler);
    $('paiement-mode').innerHTML = OI.MODES_PAIEMENT.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('');
    $('relance-copier').addEventListener('click', copierRelance);
    $('texte-relance').addEventListener('input', majLienEmail);

    // Profil
    $('form-profil').addEventListener('submit', enregistrerProfil);
    $('p-logo').addEventListener('change', function (e) { chargerLogo(e.target.files[0]); e.target.value = ''; });
    $('p-logo-retirer').addEventListener('click', function () { majApercuLogo(''); message($('message-profil'), 'Logo retiré. Pensez à enregistrer le profil.'); });

    // Sauvegarde
    $('bouton-sauvegarder').addEventListener('click', sauvegarder);
    $('entree-sauvegarde').addEventListener('change', function (e) { restaurer(e.target.files[0]); e.target.value = ''; });
    $('bouton-csv').addEventListener('click', exporterCsv);
    $('bouton-effacer').addEventListener('click', toutEffacer);

    window.addEventListener('beforeunload', function (e) {
      if (etat.edition && etat.edition.modifie) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  async function demarrer() {
    brancher();
    var ok = await Stockage.ouvrir();
    if (!ok) {
      var alerte = $('alerte-stockage');
      alerte.textContent = "Ce navigateur ne permet pas de garder les factures (navigation privée ?). Vous pouvez essayer l'outil, mais tout sera perdu en fermant la page.";
      alerte.hidden = false;
    }
    try {
      etat.factures = (await Stockage.tout('factures')).map(OI.normaliserFacture);
      var reglage = await Stockage.lire('reglages', 'profil');
      if (reglage && reglage.valeur) etat.profil = OI.normaliserProfil(reglage.valeur);
    } catch (e) {
      etat.factures = [];
    }
    suivreAdresse();

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* hors ligne facultatif */ });
    }
  }

  window.OpenInvoiceApp = { etat: etat, pret: demarrer() };
})();
