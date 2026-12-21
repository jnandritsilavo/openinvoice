/*!
 * ariary-lettres — écrire un montant en ariary en toutes lettres,
 * en français et en malgache.
 * Licence MIT.
 *
 * Ce fichier fonctionne tel quel :
 *   - dans un navigateur, avec <script src="ariary-lettres.js"></script>
 *     (même ouvert hors ligne, depuis le disque) → objet global `AriaryLettres` ;
 *   - dans Node.js, avec require("ariary-lettres") ou import.
 */
(function (racine, fabrique) {
  "use strict";
  if (typeof module === "object" && module.exports) {
    module.exports = fabrique();
  } else {
    racine.AriaryLettres = fabrique();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** Plus grand montant pris en charge : 999 999 999 999 (moins de mille milliards). */
  var MAX = 999999999999;

  // ---------------------------------------------------------------------------
  // Lecture du montant
  // ---------------------------------------------------------------------------

  function erreur(message) {
    var e = new RangeError(message);
    e.name = "AriaryLettresError";
    return e;
  }

  /**
   * Transforme ce que l'utilisateur a saisi en entier.
   * Accepte : 1250000, 1250000n, "1 250 000", "1.250.000", "1,250,000",
   * "1 250 000,00", "1250000 Ar", "MGA 1 250 000".
   * Refuse : les montants négatifs, non entiers, vides ou trop grands.
   */
  function lireMontant(valeur) {
    var n;
    if (typeof valeur === "bigint") {
      if (valeur < 0n) throw erreur("Le montant ne peut pas être négatif.");
      if (valeur > BigInt(MAX)) throw erreur("Montant trop grand (maximum 999 999 999 999).");
      return Number(valeur);
    }
    if (typeof valeur === "number") {
      if (!isFinite(valeur)) throw erreur("Le montant doit être un nombre.");
      n = valeur;
    } else if (typeof valeur === "string") {
      n = lireTexte(valeur);
    } else {
      throw erreur("Le montant doit être un nombre ou un texte.");
    }
    if (n < 0) throw erreur("Le montant ne peut pas être négatif.");
    if (Math.floor(n) !== n) {
      throw erreur("Un montant en ariary s'écrit sans décimales.");
    }
    if (n > MAX) throw erreur("Montant trop grand (maximum 999 999 999 999).");
    return n;
  }

  function lireTexte(texte) {
    var s = String(texte)
      .replace(/ariary|mga|ar\.?/gi, "")
      .replace(/[\s  '’_]/g, "");
    if (s === "") throw erreur("Aucun montant saisi.");
    var negatif = false;
    if (s.charAt(0) === "-") {
      negatif = true;
      s = s.slice(1);
    } else if (s.charAt(0) === "+") {
      s = s.slice(1);
    }
    if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) {
      throw erreur("Montant illisible : « " + texte + " ».");
    }

    var entier = s;
    var decimales = "";
    var aPoint = s.indexOf(".") >= 0;
    var aVirgule = s.indexOf(",") >= 0;

    if (aPoint && aVirgule) {
      // Le dernier séparateur est celui des décimales : 1.250.000,00 ou 1,250,000.00
      var dernier = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
      var sepDecimal = s.charAt(dernier);
      var sepMilliers = sepDecimal === "," ? "." : ",";
      entier = s.slice(0, dernier);
      decimales = s.slice(dernier + 1);
      if (entier.indexOf(sepDecimal) >= 0) throw erreur("Montant illisible : « " + texte + " ».");
      if (!groupesValides(entier, sepMilliers)) throw erreur("Montant illisible : « " + texte + " ».");
      entier = entier.split(sepMilliers).join("");
    } else if (aPoint || aVirgule) {
      var sep = aPoint ? "." : ",";
      var morceaux = s.split(sep);
      var groupes =
        morceaux.length > 2 ||
        (morceaux[1].length === 3 && morceaux[0].length > 0 && morceaux[0].charAt(0) !== "0");
      if (groupes) {
        // 1.250.000 ou 1,250 : séparateur de milliers
        if (!groupesValides(s, sep)) throw erreur("Montant illisible : « " + texte + " ».");
        entier = morceaux.join("");
      } else {
        // 1250,5 ou 1250.00 : séparateur décimal
        entier = morceaux[0];
        decimales = morceaux[1];
      }
    }

    if (entier === "" || !/^[0-9]+$/.test(entier)) throw erreur("Montant illisible : « " + texte + " ».");
    if (decimales !== "" && !/^0+$/.test(decimales)) {
      if (!/^[0-9]+$/.test(decimales)) throw erreur("Montant illisible : « " + texte + " ».");
      throw erreur("Un montant en ariary s'écrit sans décimales.");
    }
    entier = entier.replace(/^0+(?=[0-9])/, "");
    if (entier.length > 12) throw erreur("Montant trop grand (maximum 999 999 999 999).");
    var n = Number(entier);
    return negatif && n !== 0 ? -n : n;
  }

  function groupesValides(s, sep) {
    var g = s.split(sep);
    if (g[0].length < 1 || g[0].length > 3) return false;
    for (var i = 1; i < g.length; i++) {
      if (g[i].length !== 3) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Français
  // ---------------------------------------------------------------------------

  var FR_UNITES = [
    "zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf",
    "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"
  ];
  var FR_DIZAINES = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante"];

  // 0 à 99. `invariable` : « quatre-vingt » sans s (devant « mille »).
  function fr99(n, r90, invariable) {
    var et = r90 ? "-et-" : " et ";
    if (n < 17) return FR_UNITES[n];
    if (n < 20) return "dix-" + FR_UNITES[n - 10];
    var d = Math.floor(n / 10);
    var u = n % 10;
    if (d <= 6) {
      if (u === 0) return FR_DIZAINES[d];
      if (u === 1) return FR_DIZAINES[d] + et + "un";
      return FR_DIZAINES[d] + "-" + FR_UNITES[u];
    }
    if (d === 7) {
      if (n === 71) return "soixante" + et + "onze";
      return "soixante-" + fr99(n - 60, r90, false);
    }
    if (n === 80) return invariable ? "quatre-vingt" : "quatre-vingts";
    return "quatre-vingt-" + fr99(n - 80, r90, false);
  }

  // 0 à 999. `invariable` : pas de s à « cents » ni à « quatre-vingts » (devant « mille »).
  function fr999(n, r90, invariable) {
    var sep = r90 ? "-" : " ";
    var c = Math.floor(n / 100);
    var reste = n % 100;
    var morceaux = [];
    if (c === 1) {
      morceaux.push("cent");
    } else if (c > 1) {
      morceaux.push(FR_UNITES[c] + sep + (reste === 0 && !invariable ? "cents" : "cent"));
    }
    if (reste > 0 || c === 0) morceaux.push(fr99(reste, r90, invariable));
    return morceaux.join(sep);
  }

  /**
   * Écrit un entier en lettres, en français.
   * options.orthographe : "classique" (par défaut) ou "1990"
   * (rectifications de 1990 : traits d'union partout, « vingt-et-un »).
   */
  function francais(valeur, options) {
    var n = lireMontant(valeur);
    var r90 = !!(options && (options.orthographe === "1990" || options.orthographe === 1990));
    if (n === 0) return "zéro";
    var sep = r90 ? "-" : " ";

    var milliards = Math.floor(n / 1e9);
    var millions = Math.floor((n % 1e9) / 1e6);
    var milliers = Math.floor((n % 1e6) / 1000);
    var unites = n % 1000;

    // « million » et « milliard » sont des noms : toujours séparés par une espace.
    var noms = [];
    if (milliards) noms.push(fr999(milliards, r90, false) + (milliards > 1 ? " milliards" : " milliard"));
    if (millions) noms.push(fr999(millions, r90, false) + (millions > 1 ? " millions" : " million"));

    var bas = [];
    if (milliers === 1) bas.push("mille");
    else if (milliers > 1) bas.push(fr999(milliers, r90, true) + sep + "mille");
    if (unites) bas.push(fr999(unites, r90, false));

    if (bas.length) noms.push(bas.join(sep));
    return noms.join(" ");
  }

  // ---------------------------------------------------------------------------
  // Malagasy
  // ---------------------------------------------------------------------------
  //
  // On commence par l'unité et on monte vers les grandes valeurs :
  //   - « ambin'ny » entre l'unité et « folo » (11 à 19) ;
  //   - « amby » entre l'unité et une dizaine, et devant « zato » (100) ;
  //   - « sy » devant une centaine composée (roanjato…) et devant
  //     arivo, alina, hetsy et tapitrisa ;
  //   - « iray » devient « iraika » devant « ambin'ny » et « amby ».
  // Au-delà du million, le nombre de « tapitrisa » s'écrit avec les mêmes règles :
  //   280 000 000 = « valopolo sy roanjato tapitrisa ».

  var MG_UNITES = ["aotra", "iray", "roa", "telo", "efatra", "dimy", "enina", "fito", "valo", "sivy"];
  var MG_DIZAINES = ["", "folo", "roapolo", "telopolo", "efapolo", "dimampolo", "enimpolo", "fitopolo", "valopolo", "sivifolo"];
  var MG_CENTAINES = ["", "zato", "roanjato", "telonjato", "efajato", "dimanjato", "eninjato", "fitonjato", "valonjato", "sivinjato"];

  // 1 à 999 999 ; renvoie "" pour 0.
  function mgMoinsDunMillion(n) {
    var u = n % 10;
    var d = Math.floor(n / 10) % 10;
    var c = Math.floor(n / 100) % 10;
    var m = Math.floor(n / 1000) % 10;
    var a = Math.floor(n / 10000) % 10;
    var h = Math.floor(n / 100000) % 10;

    var bloc = u ? MG_UNITES[u] : "";
    if (d) {
      if (bloc) {
        bloc = (u === 1 ? "iraika" : bloc) + (d === 1 ? " ambin'ny " : " amby ") + MG_DIZAINES[d];
      } else {
        bloc = MG_DIZAINES[d];
      }
    }
    if (c) {
      if (bloc) {
        var lien = c === 1 ? "amby" : "sy";
        if (bloc === "iray" && lien === "amby") bloc = "iraika";
        bloc = bloc + " " + lien + " " + MG_CENTAINES[c];
      } else {
        bloc = MG_CENTAINES[c];
      }
    }

    var termes = [];
    if (bloc) termes.push(bloc);
    if (m) termes.push(m === 1 ? "arivo" : MG_UNITES[m] + " arivo");
    if (a) termes.push(MG_UNITES[a] + " alina");
    if (h) termes.push(MG_UNITES[h] + " hetsy");
    return termes.join(" sy ");
  }

  function mgEntier(n) {
    if (n === 0) return "aotra";
    var millions = Math.floor(n / 1e6);
    var reste = n % 1e6;
    var termes = [];
    if (reste) termes.push(mgMoinsDunMillion(reste));
    if (millions) termes.push(millions === 1 ? "iray tapitrisa" : mgEntier(millions) + " tapitrisa");
    return termes.join(" sy ");
  }

  /** Écrit un entier en lettres, en malagasy. */
  function malagasy(valeur) {
    return mgEntier(lireMontant(valeur));
  }

  // ---------------------------------------------------------------------------
  // Montants en ariary
  // ---------------------------------------------------------------------------

  function majuscules(texte, mode) {
    switch (mode) {
      case "premiere":
      case "première":
        return texte.charAt(0).toUpperCase() + texte.slice(1);
      case "mots":
        return texte.replace(/(^|[\s-])([a-zà-ÿ])/g, function (_, avant, lettre) {
          return avant + lettre.toUpperCase();
        });
      case "toutes":
        return texte.toUpperCase();
      case undefined:
      case null:
      case "":
      case "aucune":
        return texte;
      default:
        throw erreur("Option majuscule inconnue : « " + mode + " ».");
    }
  }

  /**
   * Écrit un montant en ariary en toutes lettres.
   *
   * @param valeur  nombre, BigInt ou texte (« 1 250 000 », « 1.250.000 Ar »…)
   * @param options {
   *   langue:      "fr" (par défaut) ou "mg",
   *   devise:      true (par défaut) pour ajouter « ariary », false sinon,
   *   majuscule:   "aucune" (par défaut), "premiere", "mots" ou "toutes",
   *   orthographe: "classique" (par défaut) ou "1990" — français seulement
   * }
   */
  function enLettres(valeur, options) {
    options = options || {};
    var n = lireMontant(valeur);
    var langue = (options.langue || options.lang || "fr").toLowerCase();
    var avecDevise = options.devise !== false;
    var texte;

    if (langue === "fr") {
      texte = francais(n, options);
      if (avecDevise) {
        // « un million d'ariary », mais « un million deux cents ariary ».
        texte += n >= 1e6 && n % 1e6 === 0 ? " d'ariary" : " ariary";
      }
    } else if (langue === "mg") {
      texte = malagasy(n);
      if (avecDevise) texte += " ariary";
    } else {
      throw erreur("Langue inconnue : « " + langue + " » (fr ou mg).");
    }
    return majuscules(texte, options.majuscule);
  }

  /** Les deux langues d'un coup : { montant, fr, mg }. */
  function lesDeux(valeur, options) {
    var n = lireMontant(valeur);
    var o = options || {};
    return {
      montant: n,
      fr: enLettres(n, assigner(o, { langue: "fr" })),
      mg: enLettres(n, assigner(o, { langue: "mg" }))
    };
  }

  function assigner(base, ajout) {
    var r = {};
    var k;
    for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) r[k] = base[k];
    for (k in ajout) if (Object.prototype.hasOwnProperty.call(ajout, k)) r[k] = ajout[k];
    return r;
  }

  /** Affiche un entier avec des espaces entre les milliers : 1250000 → « 1 250 000 ». */
  function formaterChiffres(valeur) {
    var n = lireMontant(valeur);
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  return {
    MAX: MAX,
    enLettres: enLettres,
    lesDeux: lesDeux,
    francais: francais,
    malagasy: malagasy,
    lireMontant: lireMontant,
    formaterChiffres: formaterChiffres,
    // Noms anglais
    toWords: enLettres,
    both: lesDeux,
    french: francais,
    parseAmount: lireMontant,
    formatDigits: formaterChiffres
  };
});
