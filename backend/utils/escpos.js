/**
 * ============================================================================
 *  backend/utils/escpos.js — Générateur de commandes ESC/POS
 * ============================================================================
 *
 *  ESC/POS est le langage universel des imprimantes thermiques de caisse.
 *  Ce module génère des buffers binaires prêts à être envoyés en TCP (réseau)
 *  ou en USB/série, SANS dépendance externe.
 *
 *  Commandes implémentées :
 *    ESC @        — Réinitialiser l'imprimante
 *    ESC ! n      — Style de police (gras, double largeur, double hauteur)
 *    ESC a n      — Alignement (0=gauche, 1=centre, 2=droite)
 *    GS ! n       — Taille de caractère (0=normal, 16=double haut, 32=double large)
 *    LF           — Saut de ligne
 *    ESC d n      — Avancer le papier de n lignes
 *    GS V 1       — Coupe partielle du papier
 *    DLE EOT 1    — Status request (détection connecté)
 *
 *  Usage :
 *    const ep = new EscPos();
 *    ep.init().aligner('centre').gras(true).texte('NOM COMMERCE').gras(false)
 *      .sautLigne(2).aligner('gauche').texte('Article    10.00').sautLigne()
 *      .couper();
 *    envoyer(printer.adresse_ip, printer.port_tcp, ep.buffer());
 * ============================================================================
 */

const net = require('net');

// Codes ESC/POS de base
const ESC = 0x1B;
const GS  = 0x1D;
const LF  = 0x0A;
const NUL = 0x00;

class EscPos {
  constructor() {
    this._bytes = [];
  }

  /** Ajoute des octets bruts au buffer */
  _ajouter(...octets) {
    this._bytes.push(...octets);
    return this;
  }

  /** Initialise / réinitialise l'imprimante */
  init() {
    return this._ajouter(ESC, 0x40); // ESC @
  }

  /** Définit l'alignement : 'gauche' | 'centre' | 'droite' */
  aligner(position) {
    const MAP = { gauche: 0, centre: 1, droite: 2 };
    const n = MAP[position] ?? 0;
    return this._ajouter(ESC, 0x61, n);
  }

  /** Active/désactive le mode gras */
  gras(actif = true) {
    return this._ajouter(ESC, 0x45, actif ? 1 : 0);
  }

  /** Active/désactive le mode souligné */
  souligne(actif = true) {
    return this._ajouter(ESC, 0x2D, actif ? 1 : 0);
  }

  /**
   * Double taille : 'normal' | 'grand' (double hauteur+largeur) | 'haut' | 'large'
   */
  taille(mode = 'normal') {
    const MAP = { normal: 0x00, grand: 0x11, haut: 0x01, large: 0x10 };
    const n = MAP[mode] ?? 0x00;
    return this._ajouter(GS, 0x21, n);
  }

  /**
   * Ajoute du texte (encodé en UTF-8 puis en Latin-1 pour compatibilité
   * avec les imprimantes sans support UTF-8 complet).
   * On translittère les caractères arabes / accentués non représentables.
   */
  texte(str) {
    const latin1 = translitterer(str);
    for (let i = 0; i < latin1.length; i++) {
      this._bytes.push(latin1.charCodeAt(i) & 0xFF);
    }
    return this;
  }

  /** Ajoute un ou plusieurs sauts de ligne */
  sautLigne(n = 1) {
    for (let i = 0; i < n; i++) this._bytes.push(LF);
    return this;
  }

  /** Avance le papier de n lignes */
  avancer(n = 3) {
    return this._ajouter(ESC, 0x64, n);
  }

  /** Coupe le papier (coupe partielle — recommandée pour éviter l'usure) */
  couper() {
    return this._ajouter(GS, 0x56, 0x01);
  }

  /** Séparateur horizontal (tirets sur toute la largeur) */
  separateur(largeur = 32) {
    return this.texte('-'.repeat(largeur)).sautLigne();
  }

  /** Ligne texte gauche + texte droite (formatage tableau) */
  ligneDeuxColonnes(gauche, droite, largeurTotale = 32) {
    const espaces = largeurTotale - gauche.length - droite.length;
    const pad = espaces > 0 ? ' '.repeat(espaces) : ' ';
    return this.texte(gauche + pad + droite).sautLigne();
  }

  /** Retourne le Buffer final à envoyer à l'imprimante */
  buffer() {
    return Buffer.from(this._bytes);
  }
}

/**
 * Translittère les caractères accentués français et arabes en ASCII imprimable.
 * Les imprimantes ESC/POS basiques ne supportent souvent que le Code Page 437/850.
 */
function translitterer(str) {
  const MAP = {
    'à':'a','â':'a','ä':'a','á':'a','ã':'a',
    'è':'e','é':'e','ê':'e','ë':'e',
    'î':'i','ï':'i','í':'i',
    'ô':'o','ö':'o','ó':'o','ò':'o',
    'ù':'u','û':'u','ü':'u','ú':'u',
    'ç':'c','ñ':'n',
    'À':'A','Â':'A','Ä':'A','Á':'A',
    'È':'E','É':'E','Ê':'E','Ë':'E',
    'Î':'I','Ï':'I',
    'Ô':'O','Ö':'O',
    'Ù':'U','Û':'U','Ü':'U',
    'Ç':'C',
    // Symboles courants
    '€':'EUR','°':'deg','²':'2',
  };
  return str.split('').map(c => MAP[c] ?? (c.charCodeAt(0) > 127 ? '?' : c)).join('');
}

/**
 * Envoie un buffer ESC/POS à une imprimante réseau via TCP.
 *
 * @param {string} ip       — adresse IP de l'imprimante
 * @param {number} port     — port TCP (généralement 9100)
 * @param {Buffer} data     — buffer ESC/POS généré par EscPos
 * @param {number} timeout  — timeout en ms (défaut : 5000)
 * @returns {Promise<void>}
 */
function envoyerTCP(ip, port, data, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let done = false;

    const fin = (err) => {
      if (done) return;
      done = true;
      socket.destroy();
      err ? reject(err) : resolve();
    };

    socket.setTimeout(timeout);
    socket.on('timeout',  () => fin(new Error(`Imprimante ${ip}:${port} injoignable (timeout)`)));
    socket.on('error',    (e) => fin(e));
    socket.on('connect',  () => {
      socket.write(data, (err) => {
        if (err) return fin(err);
        // Laisser 300ms à l'imprimante pour absorber les données avant de couper
        setTimeout(() => fin(), 300);
      });
    });

    socket.connect(port, ip);
  });
}

module.exports = { EscPos, envoyerTCP };
