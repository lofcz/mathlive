import { Atom } from '../core/atom-class';
import { mathVariantToUnicode } from '../core/unicode';
import { serializeLatexValue } from '../core/registers-utils';
import { MacroAtom } from '../atoms/macro';
import { LeftRightAtom } from '../atoms/leftright';
import { ArrayAtom } from 'atoms/array';
import { EncloseAtom } from 'atoms/enclose';
import { BoxAtom } from 'atoms/box';
import { OverunderAtom } from 'atoms/overunder';
import { GenfracAtom } from 'atoms/genfrac';
import { AccentAtom } from 'atoms/accent';
import { PhantomAtom } from 'atoms/phantom';
import { SpacingAtom } from 'atoms/spacing';
import { LatexValue } from 'public/core-types';

type MathMLOptions = {
  generateID?: boolean;
  /** Color of the enclosing `<mstyle>`: atoms of this color need no other. */
  color?: string;
  /** The atoms come from `\ce`, see `chemAtoms()`. */
  chem?: boolean;
};

type MathMLStream = {
  atoms: Atom[];
  index: number;
  mathML: string;
  lastType: string;
};

const APPLY_FUNCTION = '<mo>&#x2061;</mo>';

const INVISIBLE_TIMES = '<mo>&#8290;</mo>';

/** Stands for a missing base: `{}^{14}_6 C`. A script always needs one. */
const EMPTY_BASE = '<mrow></mrow>';

function xmlEscape(string: string): string {
  return (
    string
      // `&` must be escaped first so the entities introduced below aren't
      // double-escaped.
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  );
}

function makeID(id: string | undefined, options): string {
  if (!id || !options.generateID) return '';
  // Note: the 'extid' attribute is recognized by SRE as an attribute
  // to be passed to SSML as a <mark> tag.
  return ` extid="${id}"`;
}

function scanIdentifier(stream: MathMLStream, final: number, options) {
  let result = false;
  final = final ?? stream.atoms.length;
  let mathML = '';
  let body = '';
  let atom: Atom = stream.atoms[stream.index];

  // An atom with a body and no value of its own, e.g. `\iff`, `\bmod` or
  // `\href`, is its content.
  if (
    (atom.type === 'mord' || atom.type === 'macro') &&
    typeof atom.value !== 'string' &&
    atom.body
  )
    return false;

  const variant = atom.style?.variant ?? '';
  const variantStyle = atom.style?.variantStyle ?? '';
  // `\boldsymbol` keeps the shape of the letters: italic, except for digits and
  // uppercase Greek, which are upright.
  const isBoldSymbol = !variant && variantStyle === 'bold';
  let variantProp = '';
  if (isBoldSymbol && atom.value)
    variantProp = ` mathvariant="${/^[A-Za-zα-ωϑϕϖϱϵ∂]/.test(atom.value) ? 'bold-italic' : 'bold'}"`;
  else if (atom.value && (variant || variantStyle)) {
    const unicodeVariant =
      mathVariantToUnicode(atom.value, variant, variantStyle) ?? atom.value;
    if (unicodeVariant !== atom.value) {
      stream.index += 1;
      mathML = `<mi${makeID(atom.id, options)}>${unicodeVariant}</mi>`;
      if (!parseSubsup(mathML, stream, options)) {
        stream.mathML += mathML;
        stream.lastType = 'mi';
      }

      return true;
    }

    variantProp =
      {
        'upnormal': 'normal',
        'boldnormal': 'bold',
        'italicmain': 'italic',
        'bolditalicmain': 'bold-italic',
        'updouble-struck': 'double-struck',
        'double-struck': 'double-struck',
        'boldfraktur': 'bold-fraktur',
        'calligraphic': 'script',
        'upcalligraphic': 'script',
        'script': 'script',
        'boldscript': 'bold-script',
        'boldcalligraphic': 'bold-script',
        'fraktur': 'fraktur',
        'upsans-serif': 'sans-serif',
        'boldsans-serif': 'bold-sans-serif',
        'italicsans-serif': 'sans-serif-italic',
        'bolditalicsans-serif': 'sans-serif-bold-italic',
        'monospace': 'monospace',
      }[variantStyle + variant] ?? '';
    if (variantProp) variantProp = ` mathvariant="${variantProp}"`;
  }

  const SPECIAL_IDENTIFIERS = {
    '\\exponentialE': '&#x02147;',
    '\\imaginaryI': '&#x2148;',
    '\\differentialD': '&#x2146;',
    '\\capitalDifferentialD': '&#x2145;',
    '\\alpha': '&#x03b1;',
    '\\pi': '&#x03c0;',
    '\\infty': '&#x221e;',
    '\\forall': '&#x2200;',
    '\\nexists': '&#x2204;',
    '\\exists': '&#x2203;',
    '\\hbar': '\u210F',
    '\\cdotp': '\u22C5',
    '\\ldots': '\u2026',
    '\\dots': '\u2026',
    '\\cdots': '\u22EF',
    '\\ddots': '\u22F1',
    '\\vdots': '\u22EE',
    '\\ldotp': '\u002E',
  };

  if (atom.command === '!') {
    stream.index += 1;
    mathML = '<mo>!</mo>';
    if (!parseSubsup(mathML, stream, options)) {
      stream.mathML += mathML;
      stream.lastType = 'mo';
    }
    return true;
  }

  if (SPECIAL_IDENTIFIERS[atom.command]) {
    stream.index += 1;
    let mathML = `<mi${makeID(atom.id, options)}${variantProp}>${
      SPECIAL_IDENTIFIERS[atom.command]
    }</mi>`;
    if (
      stream.lastType === 'mi' ||
      stream.lastType === 'mn' ||
      stream.lastType === 'mtext' ||
      stream.lastType === 'fence'
    )
      mathML = INVISIBLE_TIMES + mathML;
    if (!parseSubsup(mathML, stream, options)) {
      stream.mathML += mathML;
      stream.lastType = 'mi';
    }
    return true;
  }

  if (isBoldSymbol && typeof atom.value === 'string') {
    body = toString([atom]);
    stream.index += 1;
  } else if (variant || variantStyle) {
    while (
      stream.index < final &&
      (atom.type === 'mord' || atom.type === 'macro') &&
      !atom.isDigit() &&
      variant === (atom.style?.variant ?? '') &&
      variantStyle === (atom.style?.variantStyle ?? '')
    ) {
      body += toString([atom]);
      stream.index += 1;
      atom = stream.atoms[stream.index];
    }
  } else if (
    (atom.type === 'mord' || atom.type === 'macro') &&
    !atom.isDigit()
  ) {
    body += toString([atom]);
    stream.index += 1;
  }

  if (body.length > 0) {
    result = true;
    mathML = `<mi${variantProp}>${body}</mi>`;

    const lastType = stream.lastType;

    const isFunction = body === 'f' || body === 'g';
    stream.lastType = 'mi';

    if (!parseSubsup(mathML, stream, options)) {
      if (
        lastType === 'mi' ||
        lastType === 'mn' ||
        lastType === 'mtext' ||
        lastType === 'fence'
      )
        mathML = INVISIBLE_TIMES + mathML;
      stream.mathML += mathML;
    }
    // `f(x)` applies a function, `f + g` does not.
    if (isFunction && isOpenFence(stream.atoms[stream.index]))
      applyFunction(stream);
  }

  return result;
}

function isOpenFence(atom: Atom | undefined): boolean {
  return atom?.type === 'mopen' || atom?.type === 'leftright';
}

/** Mark the place between a function, with its scripts, and what it applies to. */
function applyFunction(stream: MathMLStream): void {
  stream.mathML += APPLY_FUNCTION;
  stream.lastType = 'applyfunction';
}

/** True if a function's name is followed by its argument. */
function hasArgument(atom: Atom | undefined): boolean {
  return (
    !!atom &&
    !/^(mbin|mrel|mpunct|mclose|spacing|space|newline)$/.test(atom.type ?? '')
  );
}

/**
 * Return true if the current atom is a standalone superscript atom
 * i.e. an atom with no content, except of a superscript.
 * Superscripts can be encoded either as an attribute on the last atom
 * or as a standalone, empty, atom following the one to which it applies.
 * @param {object} stream
 */
function isSuperscriptAtom(stream: MathMLStream) {
  return (
    stream.index < stream.atoms.length &&
    stream.atoms[stream.index].superscript &&
    stream.atoms[stream.index].type === 'subsup'
  );
}

function indexOfSuperscriptInNumber(stream: MathMLStream) {
  let result = -1;
  let i = stream.index;
  let done = false;
  let found = false;
  while (i < stream.atoms.length && !done && !found) {
    const atom = stream.atoms[i];
    done = !atom.isDigit();
    found = !done && atom.superscript !== undefined;
    i++;
  }

  if (found) result = i - 1;

  return result;
}

function parseSubsup(
  base: string,
  stream: MathMLStream,
  options: MathMLOptions
): boolean {
  let atom = stream.atoms[stream.index - 1];

  if (!atom) return false;

  if (!atom.superscript && !atom.subscript) {
    if (stream.atoms[stream.index]?.type === 'subsup') {
      atom = stream.atoms[stream.index];
      stream.index += 1;
    } else return false;
  }

  let { superscript: sup, subscript: sub } = atom;
  // `\ce` sets a charge after the count: `SO4^2-`. Both belong to one base.
  const next = stream.atoms[stream.index];
  if (options.chem && next?.type === 'subsup') {
    if (!sup && !next.subscript) sup = next.superscript;
    else if (!sub && !next.superscript) sub = next.subscript;
    if (sup !== atom.superscript || sub !== atom.subscript) stream.index += 1;
  }

  const superscript = toMathML(sup, options);
  const subscript = toMathML(sub, options);

  if (!superscript && !subscript) return false;

  // Labels of braces and arrows, and limits, are over and under their base.
  const mathML = makeScripts(
    base,
    subscript,
    superscript,
    atom.type !== 'subsup' && atom.subsupPlacement === 'over-under'
  );

  stream.mathML += mathML;
  stream.lastType = '';

  return true;
}

function makeScripts(
  base: string,
  below: string,
  above: string,
  isOverUnder: boolean,
  attributes = ''
): string {
  let tag: string;
  if (below && above) tag = isOverUnder ? 'munderover' : 'msubsup';
  else if (above) tag = isOverUnder ? 'mover' : 'msup';
  else if (below) tag = isOverUnder ? 'munder' : 'msub';
  else return base;
  return `<${tag}${attributes}>${base || EMPTY_BASE}${below}${above}</${tag}>`;
}

/** `mathvariant` of a text atom. */
function textVariant(atom: Atom): string {
  const isBold = atom.style?.fontSeries === 'b';
  const isItalic = atom.style?.fontShape === 'it';
  if (!isBold && !isItalic) return '';
  return ` mathvariant="${isBold ? 'bold' : ''}${isBold && isItalic ? '-' : ''}${isItalic ? 'italic' : ''}"`;
}

function scanText(stream: MathMLStream, final: number, options) {
  final = final ?? stream.atoms.length;
  const initial = stream.index;
  let mathML = '';

  let superscript = indexOfSuperscriptInNumber(stream);
  if (superscript >= 0 && superscript < final) final = superscript;

  const variant = textVariant(stream.atoms[initial]);
  while (
    stream.index < final &&
    stream.atoms[stream.index].mode === 'text' &&
    textVariant(stream.atoms[stream.index]) === variant
  ) {
    mathML += stream.atoms[stream.index].value
      ? stream.atoms[stream.index].value
      : ' ';
    stream.index += 1;
  }

  if (mathML.length > 0) {
    mathML = `<mtext${makeID(
      stream.atoms[initial].id,
      options
    )}${variant}>${xmlEscape(mathML)}</mtext>`;

    if (superscript < 0 && isSuperscriptAtom(stream)) {
      superscript = stream.index;
      stream.index += 1;
    }

    if (!parseSubsup(mathML, stream, options)) {
      stream.mathML += mathML;
      stream.lastType = 'mtext';
    }

    return true;
  }

  return false;
}

function scanNumber(stream: MathMLStream, final, options) {
  final = final ?? stream.atoms.length;
  const initial = stream.index;
  let mathML = '';

  let superscript = indexOfSuperscriptInNumber(stream);
  if (superscript >= 0 && superscript < final) final = superscript;

  const isBold = (atom: Atom) => atom.style?.variantStyle === 'bold';
  const variant = isBold(stream.atoms[initial]) ? ' mathvariant="bold"' : '';
  while (stream.index < final && stream.atoms[stream.index].isDigit()) {
    const atom = stream.atoms[stream.index];
    if (atom.type !== 'group' && isBold(atom) !== !!variant) break;
    // `{,}` is a decimal comma. `asDigit()` reads it as a decimal point.
    mathML += atom.type === 'group' ? ',' : atom.asDigit();
    stream.index += 1;
  }

  if (mathML.length <= 0) return false;

  mathML = `<mn${makeID(stream.atoms[initial].id, options)}${variant}>${mathML}</mn>`;

  if (superscript < 0 && isSuperscriptAtom(stream)) {
    superscript = stream.index;
    stream.index += 1;
  }

  if (!parseSubsup(mathML, stream, options)) {
    stream.mathML += mathML;
    stream.lastType = 'mn';
  }

  return true;
}

function scanFence(stream: MathMLStream, final: number, options) {
  let result = false;
  final = final ?? stream.atoms.length;
  let mathML = '';
  let lastType = '';

  if (stream.index < final && stream.atoms[stream.index].type === 'mopen') {
    let found = false;
    let depth = 0;
    const openIndex = stream.index;
    let closeIndex = -1;
    let index = openIndex + 1;
    while (index < final && !found) {
      if (stream.atoms[index].type === 'mopen') depth += 1;
      else if (stream.atoms[index].type === 'mclose') depth -= 1;

      if (depth === -1) {
        found = true;
        closeIndex = index;
      }

      index += 1;
    }

    if (found) {
      mathML = '<mrow>';
      mathML += toMo(stream.atoms[openIndex], options);

      mathML += toMathML(stream.atoms, options, openIndex + 1, closeIndex);

      mathML += toMo(stream.atoms[closeIndex], options);
      mathML += '</mrow>';

      stream.index = closeIndex + 1;

      if (
        stream.lastType === 'mi' ||
        stream.lastType === 'mn' ||
        stream.lastType === 'mfrac' ||
        stream.lastType === 'fence'
      )
        stream.mathML += INVISIBLE_TIMES;

      if (parseSubsup(mathML, stream, options)) {
        result = true;
        stream.lastType = '';
        mathML = '';
      }

      lastType = 'fence';
    }
  }

  if (mathML.length > 0) {
    result = true;
    stream.mathML += mathML;
    stream.lastType = lastType;
  }

  return result;
}

function scanOperator(stream: MathMLStream, final: number, options) {
  let result = false;
  final = final ?? stream.atoms.length;
  let mathML = '';
  let lastType = '';
  const atom = stream.atoms[stream.index];
  if (!atom) return false;

  const SPECIAL_OPERATORS = {
    '\\ne': '\u2260',
    '\\neq': '\u2260',
    '\\pm': '&#177;',
    '\\times': '&#215;',
    '\\colon': ':',
    '\\vert': '|',
    '\\Vert': '\u2225',
    '\\mid': '\u2223',
    '\\{': '{',
    '\\}': '}',
    '\\lbrace': '{',
    '\\rbrace': '}',
    '\\lbrack': '[',
    '\\rbrack': ']',
    '\\lparen': '(',
    '\\rparen': ')',
    '\\langle': '\u27E8',
    '\\rangle': '\u27E9',
    '\\lfloor': '\u230A',
    '\\rfloor': '\u230B',
    '\\lceil': '\u2308',
    '\\rceil': '\u2309',
  };

  if (SPECIAL_OPERATORS[atom.command]) {
    stream.index += 1;
    const mathML = `<mo${makeID(atom.id, options)}>${
      SPECIAL_OPERATORS[atom.command]
    }</mo>`;
    if (!parseSubsup(mathML, stream, options)) {
      stream.mathML += mathML;
      stream.lastType = 'mo';
    }
    return true;
  }
  if (stream.index < final && (atom.type === 'mbin' || atom.type === 'mrel')) {
    mathML += atomToMathML(stream.atoms[stream.index], options);
    stream.index += 1;
    lastType = 'mo';
  } else if (
    stream.index < final &&
    (atom.type === 'mop' ||
      atom.type === 'operator' ||
      atom.type === 'extensible-symbol')
  ) {
    const { mathML: op, isName } = operatorName(atom, options);

    if (
      atom.subsupPlacement === 'over-under' &&
      (atom.superscript || atom.subscript)
    ) {
      // Operator with limits, e.g. \sum
      if (atom.superscript && atom.subscript) {
        // Both superscript and subscript
        mathML += '<munderover>' + op;

        mathML += toMathML(atom.subscript, options);
        mathML += toMathML(atom.superscript, options);
        mathML += '</munderover>';
      } else if (atom.superscript) {
        // Superscript only
        mathML += '<mover>' + op;
        mathML += toMathML(atom.superscript, options);
        mathML += '</mover>';
      } else if (atom.subscript) {
        // Subscript only
        mathML += '<munder>' + op;
        mathML += toMathML(atom.subscript, options);
        mathML += '</munder>';
      }

      stream.mathML += mathML;
      stream.lastType = 'mo';
      stream.index += 1;
      if (isName && hasArgument(stream.atoms[stream.index]))
        applyFunction(stream);
      return true;
    }
    mathML += op;
    lastType = isName ? 'mi' : 'mo';
    stream.index += 1;
    if (isName) {
      if (stream.lastType === 'mi' || stream.lastType === 'mn')
        stream.mathML += INVISIBLE_TIMES;
      if (!parseSubsup(mathML, stream, options)) {
        stream.mathML += mathML;
        stream.lastType = lastType;
      }
      if (hasArgument(stream.atoms[stream.index])) applyFunction(stream);
      return true;
    }
  }
  if (mathML.length > 0) {
    result = true;
    if (!parseSubsup(mathML, stream, options)) {
      stream.mathML += mathML;
      stream.lastType = lastType;
    }
  }

  return result;
}

/** An operator: the sign, or the name of a function as an identifier. */
function operatorName(
  atom: Atom,
  options: MathMLOptions
): { mathML: string; isName: boolean } {
  const id = makeID(atom.id, options);
  if (typeof atom.value === 'string') {
    // The names of functions have letters, the signs (`∑`, `∫`) do not.
    if (/^[\p{L}\s\u2009]{2,}$/u.test(atom.value))
      return { mathML: `<mi${id}>${xmlEscape(atom.value)}</mi>`, isName: true };
    return { mathML: toMo(atom, options), isName: false };
  }
  // `\operatorname{tg}`: a name, unless its content is more than letters.
  const body = (atom.body ?? []).filter((x) => x.type !== 'first');
  if (
    /^\\operatorname/.test(atom.command) &&
    body.every(
      (x) => typeof x.value === 'string' && !x.superscript && !x.subscript
    )
  )
    return { mathML: `<mi${id}>${toString(body)}</mi>`, isName: true };
  return { mathML: toMathML(atom.body, options), isName: false };
}

/** The end of the run of atoms that have the same color of their own. */
function endOfColor(atoms: readonly Atom[], index: number, final: number) {
  const color = atoms[index].style?.color;
  while (index < final && atoms[index].style?.color === color) index += 1;
  return index;
}

/**
 * `\ce` positions its scripts with invisible struts: `H{\vphantom{X}}_{2}`.
 * They only serve the layout. In MathML the script belongs to what is before it,
 * and the scripts before a symbol (`^{14}_{6}C`) to an empty base.
 */
function chemAtoms(atoms: readonly Atom[]): Atom[] {
  const content = (x: Atom) => (x.body ?? []).filter((y) => y.type !== 'first');
  const isStrut = (x: Atom) =>
    x.type === 'group' &&
    content(x).length === 1 &&
    content(x)[0].command === '\\vphantom';
  const scripts = (x: Atom) =>
    [...(x.superscript ?? []), ...(x.subscript ?? [])].filter(
      (y) => y.type !== 'first'
    );

  const result: Atom[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const atom = atoms[i];
    if (!isStrut(atom)) {
      result.push(atom);
      continue;
    }
    const next = atoms[i + 1];
    if (next?.type !== 'subsup') continue;
    // The width that the scripts before a symbol take: they follow, moved over it
    if (scripts(next).every((x) => x.command === '\\hphantom')) {
      i += 1;
      continue;
    }
    const isBefore = scripts(next).some((x) => x.type === 'overlap');
    const last = result[result.length - 1];
    if (
      isBefore ||
      !last ||
      !/^(mord|group|mclose|subsup)$/.test(last.type ?? '')
    )
      result.push(atom);
  }
  return result;
}

/**
 * Given an atom or an array of atoms, return their MathML representation as
 * a string.
 * @param {string|Atom|Atom[]} input
 * @param initial index of the input to start conversion from
 * @param final last index of the input to stop conversion to
 */
export function toMathML(
  input: number | boolean | string | Atom | readonly Atom[] | undefined,
  options?: MathMLOptions,
  initial?: number,
  final?: number
): string {
  options ??= {};
  const result: MathMLStream = {
    atoms: [],
    index: initial ?? 0,
    mathML: '',
    lastType: '',
  };

  if (typeof input === 'number' || typeof input === 'boolean')
    result.mathML = input.toString();
  else if (typeof input === 'string') result.mathML = input;
  else if (input instanceof Atom) result.mathML = atomToMathML(input, options);
  else if (Array.isArray(input)) {
    // The atoms of a fence are part of a list that is already clean
    result.atoms =
      options.chem && initial === undefined ? chemAtoms(input) : input;
    let count = 0;
    final = final ?? result.atoms.length;

    while (result.index < final) {
      const color = result.atoms[result.index].style?.color;
      const end = endOfColor(result.atoms, result.index, final);
      if (color && color !== options.color) {
        const mathML = toMathML(result.atoms.slice(result.index, end), {
          ...options,
          color,
        });
        result.index = end;
        result.lastType = '';
        if (mathML) {
          count += 1;
          const colored = `<mstyle mathcolor="${xmlEscape(color)}">${mathML}</mstyle>`;
          // Scripts of another color follow as an atom of their own
          const hasScripts = result.atoms[end]?.type === 'subsup';
          if (hasScripts) result.index += 1;
          if (!hasScripts || !parseSubsup(colored, result, options))
            result.mathML += colored;
        }
        continue;
      }
      // Text, a number or an identifier ends where the color changes
      if (
        scanText(result, end, options) ||
        scanNumber(result, end, options) ||
        scanIdentifier(result, end, options) ||
        scanOperator(result, final, options) ||
        scanFence(result, final, options)
      )
        count += 1;
      else if (result.index < final) {
        let mathML = atomToMathML(result.atoms![result.index], options);
        if (
          result.lastType === 'mn' &&
          mathML.length > 0 &&
          result.atoms[result.index].type === 'genfrac'
        ) {
          // If this is a fraction preceded by a number (e.g. 2 1/2),
          // add an "invisible plus" (U+0264) character in front of it
          mathML = '<mo>&#x2064;</mo>' + mathML;
        }

        if (result.atoms[result.index].type === 'genfrac')
          result.lastType = 'mfrac';
        else result.lastType = '';

        result.index += 1;

        if (parseSubsup(mathML, result, options)) count += 1;
        else {
          if (mathML.length > 0) {
            result.mathML += mathML;
            count += 1;
          }
        }
      }
    }

    // If there are more than a single element, wrap them in a mrow tag.
    if (count > 1) result.mathML = '<mrow>' + result.mathML + '</mrow>';
  }

  return result.mathML;
}

/** A length as MathML writes it. It has no `mu`, an 18th of an `em`. */
function mathMLLength(value: LatexValue | undefined): string | undefined {
  if (!value || !('dimension' in value)) return undefined;
  const { dimension, unit } = value;
  if (unit === 'mu') return `${dimension / 18}em`;
  if (!unit || !/^(em|ex|px|pt|pc|cm|mm|in)$/.test(unit)) return undefined;
  return `${dimension}${unit}`;
}

function toMo(atom, options) {
  let result = '';
  const body = toString(atom.value);
  if (body) result = '<mo' + makeID(atom.id, options) + '>' + body + '</mo>';

  return result;
}

function toString(atoms) {
  if (!atoms) return '';
  if (typeof atoms === 'string') return xmlEscape(atoms);
  if (!Array.isArray(atoms) && typeof atoms.body === 'string')
    return xmlEscape(atoms.body);

  let result = '';
  for (const atom of atoms)
    if (typeof atom.value === 'string') result += atom.value;

  return xmlEscape(result);
}

/**
 * Return a MathML fragment representation of a single atom
 *
 */
function atomToMathML(atom: Atom, options: MathMLOptions): string {
  if (atom.mode === 'text')
    return `<mi${makeID(atom.id, options)}>${xmlEscape(atom.value)}</mi>`;

  // For named SVG atoms, map to a Unicode char
  const SVG_CODE_POINTS = {
    widehat: '^',
    widecheck: 'ˇ',
    widetilde: '~',
    utilde: '~',
    overleftarrow: '\u2190',
    underleftarrow: '\u2190',
    xleftarrow: '\u2190',
    longleftarrow: '\u2190',
    overrightarrow: '\u2192',
    underrightarrow: '\u2192',
    xrightarrow: '\u2192',
    longrightarrow: '\u2192',
    underbrace: '\u23DF',
    overbrace: '\u23DE',
    overgroup: '\u23E0',
    undergroup: '\u23E1',
    overleftrightarrow: '\u2194',
    underleftrightarrow: '\u2194',
    xleftrightarrow: '\u2194',
    longleftrightarrow: '\u2194',
    Overrightarrow: '\u21D2',
    xRightarrow: '\u21D2',
    overleftharpoon: '\u21BC',
    xleftharpoonup: '\u21BC',
    overrightharpoon: '\u21C0',
    xrightharpoonup: '\u21C0',
    xLeftarrow: '\u21D0',
    xLeftrightarrow: '\u21D4',
    xhookleftarrow: '\u21A9',
    xhookrightarrow: '\u21AA',
    xmapsto: '\u21A6',
    xrightharpoondown: '\u21C1',
    xleftharpoondown: '\u21BD',
    xrightleftharpoons: '\u21CC',
    longrightleftharpoons: '\u21CC',
    xleftrightharpoons: '\u21CB',
    xtwoheadleftarrow: '\u219E',
    xtwoheadrightarrow: '\u21A0',
    xlongequal: '=',
    xtofrom: '\u21C4',
    xleftrightarrows: '\u21C4',
    longleftrightarrows: '\u21C4',
    xRightleftharpoons: '\u21CC', // Not a perfect match.
    longRightleftharpoons: '\u21CC', // Not a perfect match.
    xLeftrightharpoons: '\u21CB', // None better available.
    longLeftrightharpoons: '\u21CB', // None better available.
    overarc: '\u23DC',
    underarc: '\u23DD',
    overlinesegment: '\u203E', // The ends of the segment have no character.
    underlinesegment: '\u203E',
  };
  // A sign that is as wide as what is under, over or beside it. The accents come
  // in several widths: `widehat1`...`widehat4`.
  const stretchy = (name: string | undefined) => {
    const sign = name && SVG_CODE_POINTS[name.replace(/\d$/, '')];
    return sign ? `<mo stretchy="true">${sign}</mo>` : '';
  };

  const SPACING = {
    '\\!': -3 / 18,
    '\\ ': 6 / 18,
    '\\,': 3 / 18,
    '\\:': 4 / 18,
    '\\>': 4 / 18,
    '\\;': 5 / 18,
    '\\enspace': 0.5,
    '\\quad': 1,
    '\\qquad': 2,
    '\\enskip': 0.5,
    '\\thinspace': 3 / 18,
    '\\medspace': 4 / 18,
    '\\thickspace': 5 / 18,
    '\\negthinspace': -3 / 18,
    '\\negmedspace': -4 / 18,
    '\\negthickspace': -5 / 18,
  };

  let result = '';
  let sep = '';
  let col;
  let row;
  let i;

  const { command } = atom;

  if (atom.command === '\\error') {
    return `<merror${makeID(atom.id, options)}>${toMathML(
      atom.body,
      options
    )}</merror>`;
  }

  const SPECIAL_DELIMS = {
    '\\vert': '|',
    '\\Vert': '\u2225',
    '\\|': '\u2225',
    '\\mid': '\u2223',
    '\\lbrack': '[',
    '\\rbrack': ']',
    '\\{': '{',
    '\\}': '}',
    '\\lbrace': '{',
    '\\rbrace': '}',
    '\\lparen': '(',
    '\\rparen': ')',
    '\\langle': '\u27E8',
    '\\rangle': '\u27E9',
    '\\lfloor': '\u230A',
    '\\rfloor': '\u230B',
    '\\lceil': '\u2308',
    '\\rceil': '\u2309',
  };

  const SPECIAL_ACCENTS = {
    '\\vec': '&#x20d7;',
    '\\acute': '&#x00b4;',
    '\\grave': '&#x0060;',
    '\\dot': '&#x02d9;',
    '\\ddot': '&#x00a8;',
    '\\tilde': '&#x007e;',
    '\\bar': '&#x02c9;',
    '\\breve': '&#x02d8;',
    '\\check': '&#x02c7;',
    '\\hat': '&#x005e;',
  };

  if (command === '\\overline' || command === '\\underline') {
    const [tag, attribute] =
      command === '\\overline'
        ? ['mover', 'accent']
        : ['munder', 'accentunder'];
    return (
      `<${tag} ${attribute}="true"${makeID(atom.id, options)}>` +
      (toMathML(atom.body, options) || EMPTY_BASE) +
      `<mo stretchy="true">\u203E</mo></${tag}>`
    );
  }

  if (command === '\\not') {
    // The slash is drawn over the sign that follows it
    const sign = atom.body?.[atom.body.length - 1];
    if (typeof sign?.value === 'string' && sign.value)
      return `<mo${makeID(atom.id, options)}>${xmlEscape((sign.value + '\u0338').normalize('NFC'))}</mo>`;
    return toMathML(atom.body, options);
  }

  switch (atom.type) {
    case 'first':
      break; // Nothing to do
    case 'error':
      // Line breaks (\\) in multiline environments are represented by the table structure
      // in MathML, so we don't need to output anything for them
      if (atom.command === '\\\\') break;
      // For other error atoms, wrap in merror
      result = `<merror${makeID(atom.id, options)}>${toMathML(
        atom.body,
        options
      )}</merror>`;
      break;
    case 'group':
    case 'root':
      result = toMathML(atom.body, options);
      break;

    case 'array':
      const arrayAtom = atom as ArrayAtom;
      if (
        (arrayAtom.leftDelim && arrayAtom.leftDelim !== '.') ||
        (arrayAtom.rightDelim && arrayAtom.rightDelim !== '.')
      ) {
        result += '<mrow>';
        if (arrayAtom.leftDelim && arrayAtom.leftDelim !== '.')
          result += `<mo fence="true">${xmlEscape(SPECIAL_DELIMS[arrayAtom.leftDelim] || arrayAtom.leftDelim)}</mo>`;
      }

      result += '<mtable';
      if (arrayAtom.colFormat) {
        result += ' columnalign="';
        for (i = 0; i < arrayAtom.colFormat.length; i++) {
          const format = arrayAtom.colFormat[i];
          if ('align' in format) {
            result +=
              { l: 'left', c: 'center', r: 'right' }[format.align] + ' ';
          }
        }

        result += '"';
      }

      // Rules between rows (`\hline` / `\hdashline`). MathML has no
      // partial rules, so a `\cline` is rendered as a full one.
      if (arrayAtom.rows.length > 1 && arrayAtom.hasRowRules) {
        const rowlines: string[] = [];
        for (row = 1; row < arrayAtom.rows.length; row++) {
          const rules = arrayAtom.rowRules[row];
          if (rules.length === 0) rowlines.push('none');
          else if (rules.some((rule) => rule.style === 'solid'))
            rowlines.push('solid');
          else rowlines.push('dashed');
        }
        result += ` rowlines="${rowlines.join(' ')}"`;
      }

      result += '>';
      for (row = 0; row < arrayAtom.rows.length; row++) {
        result += '<mtr>';
        for (col = 0; col < arrayAtom.rows[row].length; col++) {
          result +=
            '<mtd>' + toMathML(arrayAtom.rows[row][col], options) + '</mtd>';
        }

        result += '</mtr>';
      }

      result += '</mtable>';

      if (
        (arrayAtom.leftDelim && arrayAtom.leftDelim !== '.') ||
        (arrayAtom.rightDelim && arrayAtom.rightDelim !== '.')
      ) {
        if (arrayAtom.rightDelim && arrayAtom.rightDelim !== '.')
          result += `<mo fence="true">${xmlEscape(SPECIAL_DELIMS[arrayAtom.rightDelim!] || arrayAtom.rightDelim)}</mo>`;

        result += '</mrow>';
      }

      break;

    case 'genfrac':
      const genfracAtom = atom as GenfracAtom;
      if (genfracAtom.leftDelim || genfracAtom.rightDelim) result += '<mrow>';

      if (genfracAtom.leftDelim && genfracAtom.leftDelim !== '.') {
        result +=
          '<mo fence="true"' +
          makeID(atom.id, options) +
          '>' +
          xmlEscape(
            SPECIAL_DELIMS[genfracAtom.leftDelim] || genfracAtom.leftDelim
          ) +
          '</mo>';
      }

      if (genfracAtom.hasBarLine) {
        const thickness = genfracAtom.barThickness;
        if (thickness && 'dimension' in thickness)
          result += `<mfrac linethickness="${serializeLatexValue(thickness)}">`;
        else result += '<mfrac>';
        result += toMathML(atom.above, options) || '<mi>\u00a0</mi>';
        result += toMathML(atom.below, options) || '<mi>\u00a0</mi>';
        result += '</mfrac>';
      } else {
        // No bar line, i.e. \choose, etc...
        result += '<mfrac linethickness="0"' + makeID(atom.id, options) + '>';
        result += toMathML(atom.above, options) || '<mi>\u00a0</mi>';
        result += toMathML(atom.below, options) || '<mi>\u00a0</mi>';
        result += '</mfrac>';
      }

      if (genfracAtom.rightDelim && genfracAtom.rightDelim !== '.') {
        result +=
          '<mo fence="true"' +
          makeID(atom.id, options) +
          '>' +
          xmlEscape(
            SPECIAL_DELIMS[genfracAtom.rightDelim] || genfracAtom.rightDelim
          ) +
          '</mo>';
      }

      if (genfracAtom.leftDelim || genfracAtom.rightDelim) result += '</mrow>';

      break;

    case 'surd':
      if (!atom.hasEmptyBranch('above')) {
        result += '<mroot' + makeID(atom.id, options) + '>';
        result += toMathML(atom.body, options);
        result += toMathML(atom.above, options);
        result += '</mroot>';
      } else {
        result += '<msqrt' + makeID(atom.id, options) + '>';
        result += toMathML(atom.body, options);
        result += '</msqrt>';
      }

      break;

    case 'leftright':
      const leftrightAtom = atom as LeftRightAtom;
      const lDelim = leftrightAtom.leftDelim;
      result = '<mrow>';
      if (lDelim && lDelim !== '.') {
        result += `<mo fence="true"${makeID(atom.id, options)}>${xmlEscape(
          SPECIAL_DELIMS[lDelim] ?? lDelim
        )}</mo>`;
      }

      if (atom.body) result += toMathML(atom.body, options);

      const rDelim = leftrightAtom.matchingRightDelim();
      if (rDelim && rDelim !== '.') {
        result += `<mo fence="true"${makeID(atom.id, options)}>${xmlEscape(
          SPECIAL_DELIMS[rDelim] ?? rDelim
        )}</mo>`;
      }

      result += '</mrow>';
      break;

    case 'sizeddelim':
    case 'delim':
      result += `<mo${makeID(atom.id, options)}>${xmlEscape(
        SPECIAL_DELIMS[atom.value] || atom.value
      )}</mo>`;
      break;

    case 'accent':
      const accentAtom = atom as AccentAtom;
      result += '<mover accent="true"' + makeID(atom.id, options) + '>';
      result += toMathML(atom.body, options) || EMPTY_BASE;
      if (accentAtom.svgAccent) result += stretchy(accentAtom.svgAccent);
      else if (SPECIAL_ACCENTS[command])
        result += `<mo>${SPECIAL_ACCENTS[command]}</mo>`;
      else result += `<mo>${String.fromCodePoint(accentAtom.accent!)}</mo>`;
      result += '</mover>';
      break;

    case 'line':
      break;

    case 'overlap':
      result += toMathML(atom.body, options);
      break;

    case 'newline':
      result += '<mspace linebreak="newline"></mspace>';
      break;

    case 'overunder': {
      const { svgAbove, svgBelow, svgBody } = atom as OverunderAtom;
      const isFilled = (atoms: readonly Atom[] | undefined | null) =>
        !!atoms?.some((x) => x.type !== 'first');
      let { above, below, body } = atom;

      // `\overset{a}{\underset{b}{x}}` is one base with two labels
      const inner = body?.filter((x) => x.type !== 'first') ?? [];
      if (
        !svgAbove &&
        !svgBelow &&
        !svgBody &&
        inner.length === 1 &&
        inner[0].type === 'overunder' &&
        !(inner[0] as OverunderAtom).svgAbove &&
        !(inner[0] as OverunderAtom).svgBelow &&
        !(inner[0] as OverunderAtom).svgBody &&
        isFilled(above) !== isFilled(below) &&
        isFilled(inner[0].above) === isFilled(below) &&
        isFilled(inner[0].below) === isFilled(above)
      ) {
        above = isFilled(above) ? above : inner[0].above;
        below = isFilled(below) ? below : inner[0].below;
        body = inner[0].body;
      }

      // An arrow over the letters is an accent, a label is not
      const isAccent =
        /^over|^Over/.test(svgAbove ?? '') && svgAbove !== 'overbrace';
      const isAccentUnder =
        /^under|^wide/.test(svgBelow ?? '') && svgBelow !== 'underbrace';
      result = makeScripts(
        stretchy(svgBody) || toMathML(body, options),
        svgBelow ? stretchy(svgBelow) : toMathML(below, options),
        svgAbove ? stretchy(svgAbove) : toMathML(above, options),
        true,
        (isAccent ? ' accent="true"' : '') +
          (isAccentUnder ? ' accentunder="true"' : '') +
          makeID(atom.id, options)
      );
      break;
    }

    case 'placeholder':
      // No real equivalent in MathML -- will generate a '?'
      result += '?';
      break;

    case 'mord': {
      if (typeof atom.value !== 'string' && atom.body) {
        result = toMathML(atom.body, options);
        break;
      }
      result = typeof atom.value === 'string' ? atom.value : command;
      if (result.length > 0 && result.startsWith('\\')) {
        // This is an identifier with no special handling. Use the
        // Unicode value
        if (typeof atom.value === 'string' && atom.value.charCodeAt(0) > 255) {
          // Emit the literal character; `xmlEscape()` (applied below) handles
          // any escaping needed.
          result = String.fromCodePoint(atom.value.codePointAt(0)!);
        } else if (typeof atom.value === 'string')
          result = atom.value.charAt(0);
      } else if (atom.command === '\\char') {
        // This is a \char command, which is a Unicode character
        const val = atom.args?.[0] as LatexValue;
        if (val !== undefined && 'number' in val) {
          const codepoint = val.number;
          if (
            typeof codepoint === 'number' &&
            codepoint >= 0 &&
            codepoint <= 0x10ffff
          )
            result = String.fromCodePoint(codepoint);
        }
      } else if (typeof atom.value === 'string') result = atom.value;
      else {
        console.error('Did not expect this');
        result = '';
      }

      const tag = /\d/.test(result) ? 'mn' : 'mi';
      result = `<${tag}${makeID(atom.id, options)}>${xmlEscape(
        result
      )}</${tag}>`;
      break;
    }

    case 'mbin':
    case 'mrel':
    case 'minner':
      // `\mathrel{…}` has a body instead of a sign
      result = toMo(atom, options) || toMathML(atom.body, options);

      break;

    case 'mpunct':
      result =
        '<mo separator="true"' +
        makeID(atom.id, options) +
        '>' +
        command +
        '</mo>';
      break;

    case 'mop':
    case 'operator':
    case 'extensible-symbol':
      if (atom.value !== '\u200B') {
        // Not ZERO-WIDTH
        result = '<mo' + makeID(atom.id, options) + '>';
        result +=
          command === '\\operatorname' ? atom.body : command || atom.body;
        result += '</mo>';
      }

      break;

    // Case 'mathstyle':
    // TODO: mathstyle is a switch. Need to figure out its scope to properly wrap it around a <mstyle> tag
    // if (atom.mathstyle === 'displaystyle') {
    //     result += '<mstyle displaystyle="true">';
    //     result += '</mstyle>';
    // } else {
    //     result += '<mstyle displaystyle="false">';
    //     result += '</mstyle>';
    // };
    // break;

    case 'box':
      const boxAtom = atom as BoxAtom;
      result = '<menclose notation="box"';
      if (boxAtom.backgroundcolor && 'string' in boxAtom.backgroundcolor) {
        result +=
          ' mathbackground="' + xmlEscape(boxAtom.backgroundcolor.string) + '"';
      }

      result +=
        makeID(atom.id, options) +
        '>' +
        toMathML(atom.body, options) +
        '</menclose>';
      break;

    case 'spacing':
      result += `<mspace width="${mathMLLength((atom as SpacingAtom).width) ?? `${SPACING[command] ?? 0}em`}"/>`;
      break;

    case 'enclose':
      const encloseAtom = atom as EncloseAtom;
      result = '<menclose notation="';
      for (const notation in encloseAtom.notation) {
        if (
          Object.prototype.hasOwnProperty.call(
            encloseAtom.notation,
            notation
          ) &&
          encloseAtom.notation[notation]
        ) {
          // The notation names are filtered against a known list when the
          // atom is created. They are escaped anyway, so that an atom built
          // from other sources cannot inject attributes.
          result += sep + xmlEscape(notation);
          sep = ' ';
        }
      }

      result +=
        makeID(atom.id, options) +
        '">' +
        toMathML(atom.body, options) +
        '</menclose>';
      break;

    case 'prompt':
      result =
        '<menclose notation="roundexbox""">' +
        toMathML(atom.body, options) +
        '</menclose>';
      break;

    case 'space':
      result += '<mspace width="0.333em"/>';
      break;

    case 'subsup':
      // if (atom.superscript && atom.subscript) {
      //   result = '<msubsup>' + base;
      //   result += toMathML(atom.subscript, 0, 0, options).mathML;
      //   result += toMathML(atom.superscript, 0, 0, options).mathML;
      //   result += '</msubsup>';
      // } else if (atom.superscript) {
      //   result = '<msup>' + base;
      //   result += toMathML(atom.superscript, 0, 0, options).mathML;
      //   result += '</msup>';
      // } else if (atom.subscript) {
      //   result = '<msub>' + base;
      //   result += toMathML(atom.subscript, 0, 0, options).mathML;
      //   result += '</msub>';
      // }
      break;

    case 'phantom': {
      const phantom = atom as PhantomAtom;
      result = toMathML(atom.body, options);
      if (options.chem) {
        // These only position the scripts, see `chemAtoms()`
        if (phantom.isInvisible) result = '';
        break;
      }
      if (phantom.isInvisible) result = `<mphantom>${result}</mphantom>`;
      const size =
        (phantom.smashWidth ? ' width="0px"' : '') +
        (phantom.smashHeight ? ' height="0px"' : '') +
        (phantom.smashDepth ? ' depth="0px"' : '');
      if (size) result = `<mpadded${size}>${result}</mpadded>`;
      break;
    }
    case 'composition':
      break;
    case 'rule':
      // @todo
      break;
    case 'chem':
      result = toMathML(atom.body, { ...options, chem: true });
      break;
    case 'mopen':
      result += toMo(atom, options);
      break;
    case 'mclose':
      result += toMo(atom, options);
      break;
    case 'macro':
      {
        if (atom.body) {
          result = toMathML(atom.body, options);
          break;
        }
        const body = atom.command + toString((atom as MacroAtom).macroArgs);
        if (body) result += `<mo ${makeID(atom.id, options)}>${body}</mo>`;
      }
      break;
    case 'latexgroup':
      result += toMathML(atom.body, options);
      break;
    case 'latex':
      result +=
        '<mtext' +
        makeID(atom.id, options) +
        '>' +
        xmlEscape(atom.value) +
        '</mtext>';
      break;
    case 'tooltip':
      result += toMathML(atom.body, options);
      break;
    case 'text':
      result += `<mtext ${makeID(atom.id, options)}x>${xmlEscape(
        atom.value
      )}</mtext>`;
      break;
    default:
      if (atom.command === '\\displaystyle') {
        return `<mrow ${makeID(
          atom.id,
          options
        )} displaystyle="true">${toMathML(atom.body, options)}</mrow>`;
      }
      if (atom.command === '\\textstyle') {
        return `<mrow ${makeID(
          atom.id,
          options
        )} displaystyle="false">${toMathML(atom.body, options)}</mrow>`;
      }
      if (atom.body) return toMathML(atom.body, options);
      console.info('Unexpected element in conversion to MathML:', atom);
  }

  return result;
}
