import type { en } from './en';

/** Same shape as the English dictionary, with any text as values. */
type DeepText<T> = { [K in keyof T]: T[K] extends string ? string : DeepText<T[K]> };

/**
 * Every other language must provide exactly the English keys. English plural pairs
 * (`x_one` / `x_other`) map to Japanese `x_other` only, since Japanese has no plural forms.
 */
type JapanesePlurals<T> = {
  [
    K in keyof T as K extends `${infer Base}_one`
      ? `${Base}_other` extends keyof T
        ? never
        : K
      : K
  ]: T[K] extends string ? string : JapanesePlurals<T[K]>;
};

export type Translation = DeepText<typeof en>;
export type JapaneseTranslation = JapanesePlurals<Translation>;
