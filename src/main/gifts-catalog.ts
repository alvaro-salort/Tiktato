import fs from 'node:fs';
import path from 'node:path';
import type { AppLocale, GiftCatalogItem } from '../shared/types';
import { normalizeGiftText, stripCoinSuffix, stripTestSuffix } from '../shared/utils';

export { normalizeGiftText, stripCoinSuffix, stripTestSuffix };

const DEFAULT_GIFT_PT_NAMES: Readonly<Record<string, string>> = {
  '5655': 'Rosa',
  '15232': 'Você é incrível',
  '6064': 'GG',
  '7032': 'Maracas',
  '6247': 'Coração',
  '7934': 'Curta-me',
  '10716': 'Beijo',
  '5487': 'Coração com os dedos',
  '8239': 'Rosa branca',
  '56560': 'Minha primeira rosa',
  '5269': 'TikTok',
  '5827': 'Casquinha de sorvete',
  '5576': 'Coração (10)',
  '8913': 'Rosa (10)',
  '5658': 'Perfume',
  '6104': 'Boné',
  '6427': 'Chapéu e bigode',
  '5659': 'Cisne de papel',
  '5660': 'Coração com as mãos',
  '5585': 'Confete',
  '5509': 'Óculos de sol',
  '5586': 'Corações',
  '6267': 'Corgi',
  '17984': 'Maracas de praia',
  '8914': 'Rosa eterna',
  '7168': 'Pistola de dinheiro',
  '7122': 'Pistola de gemas',
  '17491': 'Rosas',
  '11046': 'Galáxia',
  '6789': 'Estrela do tapete vermelho',
  '5765': 'Moto',
  '5338': 'Unicórnio fantástico'
};

export const DEFAULT_GIFTS: readonly GiftCatalogItem[] = [
  {
    id: '5655',
    name: 'Rosa',
    nameEn: 'Rose',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/eba3a9bb85c33e017f3648eaf88d7189~tplv-obj.webp'
  },
  {
    id: '15232',
    name: 'Eres increíble',
    nameEn: "You're awesome",
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/resource/e9cafce8279220ed26016a71076d6a8a.png~tplv-obj.webp'
  },
  {
    id: '6064',
    name: 'GG',
    nameEn: 'GG',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/3f02fa9594bd1495ff4e8aa5ae265eef~tplv-obj.webp'
  },
  {
    id: '7032',
    name: 'Maracas',
    nameEn: 'Maracas',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/00204efcf0573192ad5d872c7beeaf5b~tplv-obj.webp'
  },
  {
    id: '6247',
    name: 'Corazón',
    nameEn: 'Heart',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/dd300fd35a757d751301fba862a258f1~tplv-obj.webp'
  },
  {
    id: '7934',
    name: 'Quiéreme',
    nameEn: 'Heart Me',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/d56945782445b0b8c8658ed44f894c7b~tplv-resize:258:258.webp'
  },
  {
    id: '10716',
    name: 'Beso',
    nameEn: 'Blow a kiss',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/resource/cdb55940740d5c83879b2934f9a7d08e.png~tplv-obj.webp'
  },
  {
    id: '5487',
    name: 'Corazón coreano',
    nameEn: 'Finger Heart',
    coins: 5,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/a4c4dc437fd3a6632aba149769491f49.png~tplv-obj.webp'
  },
  {
    id: '8239',
    name: 'Rosa blanca',
    nameEn: 'White Rose',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/a2d81f3847457be9083a9c76a59b08cb~tplv-obj.webp'
  },
  {
    id: '56560',
    name: 'Mi primera rosa',
    nameEn: 'My First Rose',
    coins: 1,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/resource/55163429fc2a3043a3273d2fcd7cd85e.png~tplv-obj.webp'
  },
  {
    id: '5269',
    name: 'TikTok',
    nameEn: 'TikTok',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/802a21ae29f9fae5abe3693de9f874bd~tplv-obj.webp'
  },
  {
    id: '5827',
    name: 'Cono de helado',
    nameEn: 'Ice Cream Cone',
    coins: 1,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/968820bc85e274713c795a6aef3f7c67~tplv-obj.webp'
  },
  {
    id: '5576',
    name: 'Corazón (10)',
    nameEn: 'Heart',
    coins: 10,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/98bea1b189fba75bf0ca766b4dc1976e.png~tplv-obj.webp'
  },
  {
    id: '8913',
    name: 'Rosa (10)',
    nameEn: 'Rosa',
    coins: 10,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/eb77ead5c3abb6da6034d3cf6cfeb438~tplv-obj.webp'
  },
  {
    id: '5658',
    name: 'Perfume',
    nameEn: 'Perfume',
    coins: 20,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/20b8f61246c7b6032777bb81bf4ee055~tplv-obj.webp'
  },
  {
    id: '6104',
    name: 'Gorra',
    nameEn: 'Cap',
    coins: 99,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/6c2ab2da19249ea570a2ece5e3377f04~tplv-obj.webp'
  },
  {
    id: '6427',
    name: 'Sombrero y bigote',
    nameEn: 'Hat and Mustache',
    coins: 99,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/2f1e4f3f5c728ffbfa35705b480fdc92~tplv-obj.webp'
  },
  {
    id: '5659',
    name: 'Cisne de papel',
    nameEn: 'Paper Crane',
    coins: 99,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/0f158a08f7886189cdabf496e8a07c21~tplv-obj.webp'
  },
  {
    id: '5660',
    name: 'Corazón con las manos',
    nameEn: 'Hand Heart',
    coins: 100,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/resource/374dfe46d5b09ce1db19be06202d34f5.png~tplv-obj.webp'
  },
  {
    id: '5585',
    name: 'Confeti',
    nameEn: 'Confetti',
    coins: 100,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/resource/472bf660b0804bb37f616d173edb8a9d.png~tplv-obj.webp'
  },
  {
    id: '5509',
    name: 'Gafas de sol',
    nameEn: 'Sunglasses',
    coins: 199,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/08af67ab13a8053269bf539fd27f3873.png~tplv-obj.webp'
  },
  {
    id: '5586',
    name: 'Corazones',
    nameEn: 'Hearts',
    coins: 199,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/934b5a10dee8376df5870a61d2ea5cb6.png~tplv-obj.webp'
  },
  {
    id: '6267',
    name: 'Corgi',
    nameEn: 'Corgi',
    coins: 299,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/148eef0884fdb12058d1c6897d1e02b9~tplv-obj.webp'
  },
  {
    id: '17984',
    name: 'Maracas de playa',
    nameEn: 'Beach Maracas',
    coins: 349,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/resource/db8bf15e39052e17289b70d9eaa926e0.png~tplv-obj.webp'
  },
  {
    id: '8914',
    name: 'Rosa de la eternidad',
    nameEn: 'Forever Rosa',
    coins: 399,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/resource/863e7947bc793f694acbe970d70440a1.png~tplv-obj.webp'
  },
  {
    id: '7168',
    name: 'Pistola de dinero',
    nameEn: 'Money Gun',
    coins: 500,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/e0589e95a2b41970f0f30f6202f5fce6~tplv-obj.webp'
  },
  {
    id: '7122',
    name: 'Pistola de Gemas',
    nameEn: 'Gem Gun',
    coins: 500,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/dd06007ade737f1001977590b11d3f61~tplv-obj.webp'
  },
  {
    id: '17491',
    name: 'Rosas',
    nameEn: 'Roses',
    coins: 500,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/resource/5bbfdb351eb6d69cfe9576b4f3683709.png~tplv-obj.webp'
  },
  {
    id: '11046',
    name: 'Galaxia',
    nameEn: 'Galaxy',
    coins: 1000,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/resource/79a02148079526539f7599150da9fd28.png~tplv-obj.webp'
  },
  {
    id: '6789',
    name: 'Estrella de la alfombra roja',
    nameEn: 'Star of Red Carpet',
    coins: 1999,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/5b9bf90278f87b9ca0c286d3c8a12936~tplv-obj.webp'
  },
  {
    id: '5765',
    name: 'Moto',
    nameEn: 'Motorcycle',
    coins: 2988,
    popular: false,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/alisg/webcast-sg/motor_icon_green.png~tplv-obj.webp'
  },
  {
    id: '5338',
    name: 'Unicornio de fantasía',
    nameEn: 'Unicorn Fantasy',
    coins: 5000,
    popular: true,
    imageUrl: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/483c644e67e9bb1dd5970f2df00b7576~tplv-obj.webp'
  }
];

export const GIFT_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['rosa', 'rose', 'rosa de prueba', 'test rose', 'rosa de teste', 'regalo de prueba', 'presente de teste'],
  ['eres increible', "you're awesome", 'youre awesome', 'you are awesome', 'voce e incrivel'],
  ['gg', 'good game'],
  ['maracas'],
  ['corazon', 'heart', 'coracao'],
  ['quiereme', 'heart me', 'curta-me', 'curta me'],
  ['beso', 'blow a kiss', 'kiss', 'beijo'],
  ['rosa blanca', 'white rose', 'rosa branca'],
  ['mi primera rosa', 'my first rose', 'minha primeira rosa'],
  ['corazon coreano', 'finger heart', 'korean heart', 'coracao com os dedos'],
  ['cono de helado', 'ice cream cone', 'helado', 'casquinha de sorvete'],
  ['corazon con las manos', 'hand heart', 'coracao com as maos'],
  ['corazones', 'hearts', 'coracoes'],
  ['rosa de la eternidad', 'forever rosa', 'forever rose', 'rosa eterna'],
  ['maracas de playa', 'beach maracas', 'maracas de praia'],
  ['rosas', 'roses'],
  ['galaxia', 'galaxy'],
  ['gorra', 'cap', 'bone'],
  ['perfume'],
  ['confeti', 'confetti', 'confete'],
  ['gafas de sol', 'sunglasses', 'lentes de sol', 'oculos de sol'],
  ['corgi'],
  ['pistola de dinero', 'money gun', 'pistola de dinheiro'],
  ['pistola de gemas', 'gem gun'],
  ['cisne de papel', 'paper crane'],
  ['sombrero y bigote', 'hat and mustache', 'chapeu e bigode'],
  ['moto', 'motorcycle'],
  ['unicornio de fantasia', 'unicorn fantasy', 'unicornio', 'unicornio fantastico'],
  ['pegaso', 'pegasus'],
  ['fenix de fuego', 'fire phoenix']
];

const TIMEZONE_TO_REGION: Readonly<Record<string, string>> = {
  'America/Buenos_Aires': 'AR',
  'America/Cordoba': 'AR',
  'America/Mendoza': 'AR',
  'America/Rosario': 'AR',
  'America/Salta': 'AR',
  'America/Tucuman': 'AR',
  'America/Catamarca': 'AR',
  'America/Jujuy': 'AR',
  'America/La_Rioja': 'AR',
  'America/Rio_Gallegos': 'AR',
  'America/San_Juan': 'AR',
  'America/San_Luis': 'AR',
  'America/Ushuaia': 'AR',
  'America/Mexico_City': 'MX',
  'America/Monterrey': 'MX',
  'America/Cancun': 'MX',
  'America/Merida': 'MX',
  'America/Tijuana': 'MX',
  'America/Chihuahua': 'MX',
  'America/Hermosillo': 'MX',
  'America/Mazatlan': 'MX',
  'America/Ciudad_Juarez': 'MX',
  'America/Matamoros': 'MX',
  'America/Ojinaga': 'MX',
  'America/Bahia_Banderas': 'MX',
  'Europe/Madrid': 'ES',
  'Atlantic/Canary': 'ES',
  'Africa/Ceuta': 'ES',
  'America/Bogota': 'CO',
  'America/Lima': 'PE',
  'America/Santiago': 'CL',
  'America/Punta_Arenas': 'CL',
  'Pacific/Easter': 'CL',
  'America/Montevideo': 'UY',
  'America/Caracas': 'VE',
  'America/Guayaquil': 'EC',
  'Pacific/Galapagos': 'EC',
  'America/La_Paz': 'BO',
  'America/Asuncion': 'PY',
  'America/Costa_Rica': 'CR',
  'America/Panama': 'PA',
  'America/Guatemala': 'GT',
  'America/Tegucigalpa': 'HN',
  'America/El_Salvador': 'SV',
  'America/Managua': 'NI',
  'America/Santo_Domingo': 'DO',
  'America/Havana': 'CU',
  'America/Puerto_Rico': 'PR',
  'America/Sao_Paulo': 'BR',
  'America/Fortaleza': 'BR',
  'America/Recife': 'BR',
  'America/Bahia': 'BR',
  'America/Belem': 'BR',
  'America/Manaus': 'BR',
  'America/Cuiaba': 'BR',
  'America/Porto_Velho': 'BR',
  'America/Boa_Vista': 'BR',
  'America/Rio_Branco': 'BR',
  'America/Maceio': 'BR',
  'America/Araguaina': 'BR',
  'America/Campo_Grande': 'BR',
  'America/Noronha': 'BR',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'Pacific/Honolulu': 'US',
  'America/Detroit': 'US',
  'America/Indiana/Indianapolis': 'US'
};

let activeCatalog: GiftCatalogItem[] = DEFAULT_GIFTS.map((item) => {
  const namePt = item.namePt || DEFAULT_GIFT_PT_NAMES[String(item.id)];
  return namePt ? { ...item, namePt } : { ...item };
});

export function getDefaultGiftPtName(id: unknown): string {
  return DEFAULT_GIFT_PT_NAMES[String(id ?? '').trim()] || '';
}

export function getActiveCatalog(): GiftCatalogItem[] {
  return activeCatalog;
}

export function findGiftById(
  giftId: unknown,
  catalog: readonly GiftCatalogItem[] = activeCatalog
): GiftCatalogItem | null {
  const id = String(giftId ?? '').trim();
  if (!id) return null;
  return (catalog || activeCatalog).find((item) => String(item.id) === id) ?? null;
}

export function findGiftByName(
  giftName: unknown,
  catalog: readonly GiftCatalogItem[] = activeCatalog
): GiftCatalogItem | null {
  const normalized = stripCoinSuffix(giftName);
  if (!normalized) return null;
  const testStripped = stripTestSuffix(giftName);
  const list = catalog || activeCatalog;
  return (
    list.find((item) => {
      const es = stripCoinSuffix(item.name);
      const en = stripCoinSuffix(item.nameEn);
      const pt = stripCoinSuffix(item.namePt || DEFAULT_GIFT_PT_NAMES[String(item.id)] || '');
      return (
        es === normalized ||
        en === normalized ||
        (Boolean(pt) && pt === normalized) ||
        Boolean(
          testStripped &&
            (es === testStripped || en === testStripped || (Boolean(pt) && pt === testStripped))
        )
      );
    }) ?? null
  );
}

export interface GiftNameLike {
  name?: string;
  nameEn?: string;
  namePt?: string;
  giftName?: string;
  giftNameRaw?: string;
}

export function getEquivalentGiftNames(
  nameOrGift: string | GiftNameLike | null | undefined,
  catalog: readonly GiftCatalogItem[] = activeCatalog
): string[] {
  const names = new Set<string>();
  const add = (text: unknown): void => {
    const clean = normalizeGiftText(text);
    const stripped = stripCoinSuffix(text);
    const testStripped = stripTestSuffix(text);
    if (clean) names.add(clean);
    if (stripped) names.add(stripped);
    if (testStripped) names.add(testStripped);
  };

  if (typeof nameOrGift === 'string') {
    add(nameOrGift);
  } else if (nameOrGift && typeof nameOrGift === 'object') {
    add(nameOrGift.name);
    add(nameOrGift.nameEn);
    add(nameOrGift.namePt);
    add(nameOrGift.giftName);
    add(nameOrGift.giftNameRaw);
  }

  const list = catalog || activeCatalog;
  for (const current of [...names]) {
    for (const group of GIFT_SYNONYM_GROUPS) {
      if (group.some((alias) => normalizeGiftText(alias) === current)) {
        group.forEach(add);
      }
    }
    for (const gift of list) {
      const ptName = gift.namePt || DEFAULT_GIFT_PT_NAMES[String(gift.id)] || '';
      const es = stripCoinSuffix(gift.name);
      const en = stripCoinSuffix(gift.nameEn);
      const pt = stripCoinSuffix(ptName);
      if (es === current || en === current || (Boolean(pt) && pt === current)) {
        add(gift.name);
        add(gift.nameEn);
        if (ptName) add(ptName);
      }
    }
  }

  return [...names];
}

export function localizeCatalogForLanguage(
  catalog: readonly GiftCatalogItem[],
  locale: AppLocale = 'es'
): GiftCatalogItem[] {
  return catalog.map((item) => {
    const ptName = item.namePt || DEFAULT_GIFT_PT_NAMES[String(item.id)] || '';
    if (locale === 'en' && item.nameEn) {
      return { ...item, name: item.nameEn, ...(ptName ? { namePt: ptName } : {}) };
    }
    if (locale === 'pt' && ptName) {
      return { ...item, name: ptName, namePt: ptName };
    }
    return ptName ? { ...item, namePt: ptName } : { ...item };
  });
}

export function detectSystemLanguage({ locale }: { locale?: string } = {}): string {
  try {
    const raw = locale || Intl.DateTimeFormat().resolvedOptions().locale || '';
    const match = String(raw).match(/^([a-zA-Z]{2,3})(?:[-_]|$)/);
    if (match) return match[1].toLowerCase();
  } catch {
    // Fallback abajo
  }
  return 'es';
}

export function detectSystemRegion({
  locale,
  timeZone
}: { locale?: string; timeZone?: string } = {}): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions();
    const rawLocale = String(locale ?? resolved.locale ?? '');
    const regionMatch = rawLocale.match(/^[a-zA-Z]{2,3}(?:[-_][a-zA-Z]{4})?[-_]([a-zA-Z]{2})(?:[-_]|$)/);
    if (regionMatch) {
      return regionMatch[1].toUpperCase();
    }

    const tz = String(timeZone ?? resolved.timeZone ?? '');
    if (tz) {
      if (tz.startsWith('America/Argentina/')) return 'AR';
      if (TIMEZONE_TO_REGION[tz]) return TIMEZONE_TO_REGION[tz];
    }
  } catch {
    // Fallback abajo
  }
  return detectSystemLanguage({ locale }) === 'es' ? 'AR' : 'US';
}

export type PartialGiftItem = Partial<GiftCatalogItem> & { id?: string | number };

export function mergeGifts(
  baseList: readonly PartialGiftItem[] | null | undefined,
  extraList: readonly PartialGiftItem[] | null | undefined
): GiftCatalogItem[] {
  const byId = new Map<string, GiftCatalogItem>();
  const popularIds = new Set(DEFAULT_GIFTS.filter((item) => item.popular).map((item) => String(item.id)));
  const defaultOrder = new Map(DEFAULT_GIFTS.map((item, idx) => [String(item.id), idx]));

  const upsert = (gift: PartialGiftItem | null | undefined, isDefault = false): void => {
    if (!gift || !gift.id) return;
    const id = String(gift.id).trim();
    if (!id) return;
    const existing = byId.get(id);
    const coins = Math.max(1, Number(gift.coins || existing?.coins || 1));
    const name = String(gift.name || existing?.name || gift.nameEn || 'Regalo').trim();
    const nameEn = String(gift.nameEn || existing?.nameEn || name).trim();
    const namePt = String(
      gift.namePt || existing?.namePt || DEFAULT_GIFT_PT_NAMES[id] || ''
    ).trim();
    const imageUrl = String(gift.imageUrl || existing?.imageUrl || '').trim();
    byId.set(id, {
      id,
      name: isDefault && existing?.name ? existing.name : name,
      nameEn,
      ...(namePt ? { namePt } : {}),
      coins,
      popular: popularIds.has(id) || (isDefault && Boolean(gift.popular)),
      imageUrl
    });
  };

  (baseList || []).forEach((gift) => upsert(gift, true));
  (extraList || []).forEach((gift) => upsert(gift, false));

  return [...byId.values()].sort((left, right) => {
    if (left.popular !== right.popular) return left.popular ? -1 : 1;
    if (left.coins !== right.coins) return left.coins - right.coins;
    const leftDefault = defaultOrder.has(left.id);
    const rightDefault = defaultOrder.has(right.id);
    if (leftDefault !== rightDefault) return leftDefault ? -1 : 1;
    if (leftDefault && rightDefault) {
      return (defaultOrder.get(left.id) ?? 0) - (defaultOrder.get(right.id) ?? 0);
    }
    return left.name.localeCompare(right.name, 'es');
  });
}

function cachePath(userDataDir: string): string {
  return path.join(userDataDir, 'gifts-cache.json');
}

export function loadGiftsCatalog(
  userDataDir?: string,
  { region, language }: { region?: string; language?: string } = {}
): GiftCatalogItem[] {
  if (!userDataDir) {
    activeCatalog = mergeGifts(DEFAULT_GIFTS, []);
    return activeCatalog;
  }
  const expectedRegion = String(region || detectSystemRegion()).toUpperCase();
  const expectedLang = language ? String(language).toLowerCase() : '';
  try {
    const file = cachePath(userDataDir);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        region?: unknown;
        language?: unknown;
        gifts?: unknown;
      };
      const regionMatch = String(parsed?.region || '').toUpperCase() === expectedRegion;
      const langMatch =
        !expectedLang ||
        !parsed?.language ||
        String(parsed.language).toLowerCase() === expectedLang;
      if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.gifts) && regionMatch && langMatch) {
        activeCatalog = mergeGifts(DEFAULT_GIFTS, parsed.gifts as PartialGiftItem[]);
        return activeCatalog;
      }
    }
  } catch {
    // Si falla el caché o la región no coincide, usamos el catálogo por defecto hasta refrescar.
  }
  activeCatalog = mergeGifts(DEFAULT_GIFTS, []);
  return activeCatalog;
}

interface RawTikTokGift {
  id?: string | number;
  name?: string;
  diamond_count?: number;
  is_displayed_on_panel?: boolean;
  is_gray?: boolean;
  for_linkmic?: boolean;
  image?: { url_list?: string[] };
  icon?: { url_list?: string[] };
}

interface RawTikTokGiftListResponse {
  data?: {
    pages?: Array<{ gifts?: RawTikTokGift[] }>;
    gifts?: RawTikTokGift[];
  };
}

interface FetchedGift {
  id: string;
  name: string;
  coins: number;
  imageUrl: string;
}

async function fetchTikTokGiftMap(lang?: string, region?: string): Promise<Map<string, FetchedGift>> {
  const safeLang = String(lang || detectSystemLanguage()).toLowerCase();
  const safeRegion = String(region || detectSystemRegion()).toUpperCase();
  const params = new URLSearchParams({
    aid: '1988',
    app_name: 'tiktok_web',
    device_platform: 'web_pc',
    app_language: safeLang,
    webcast_language: safeLang,
    browser_language: safeLang,
    region: safeRegion
  });
  const response = await fetch(`https://webcast.tiktok.com/webcast/gift/list/?${params}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': `${safeLang}-${safeRegion},${safeLang};q=0.9,en;q=0.8`,
      Referer: 'https://www.tiktok.com/'
    },
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const text = await response.text();
  if (!text) return new Map();
  const payload = JSON.parse(text) as RawTikTokGiftListResponse;
  const map = new Map<string, FetchedGift>();

  const collect = (gift: RawTikTokGift | null | undefined): void => {
    if (!gift || !gift.id) return;
    if (gift.is_displayed_on_panel === false || gift.is_gray === true || gift.for_linkmic === true) {
      return;
    }
    const id = String(gift.id);
    if (map.has(id)) return;
    const imageUrl =
      (gift.image && Array.isArray(gift.image.url_list) && gift.image.url_list[0]) ||
      (gift.icon && Array.isArray(gift.icon.url_list) && gift.icon.url_list[0]) ||
      '';
    map.set(id, {
      id,
      name: String(gift.name || '').trim(),
      coins: Math.max(1, Number(gift.diamond_count || 1)),
      imageUrl: String(imageUrl || '').trim()
    });
  };

  const pages = Array.isArray(payload.data?.pages) ? payload.data.pages : [];
  if (pages.length > 0) {
    pages.forEach((page) => (page.gifts || []).forEach(collect));
  } else {
    (payload.data?.gifts || []).forEach(collect);
  }
  return map;
}

export async function refreshGiftsCatalog(
  userDataDir?: string,
  { region, language }: { region?: string; language?: string } = {}
): Promise<GiftCatalogItem[]> {
  const targetRegion = String(region || detectSystemRegion()).toUpperCase();
  const primaryLang = String(language || detectSystemLanguage()).toLowerCase();
  const [localMap, enMap] = await Promise.all([
    fetchTikTokGiftMap(primaryLang, targetRegion).catch(() => new Map<string, FetchedGift>()),
    primaryLang === 'en'
      ? Promise.resolve(new Map<string, FetchedGift>())
      : fetchTikTokGiftMap('en', targetRegion).catch(() => new Map<string, FetchedGift>())
  ]);

  const allIds = new Set([...localMap.keys(), ...enMap.keys()]);
  const fetched: PartialGiftItem[] = [];
  for (const id of allIds) {
    const local = localMap.get(id);
    const en = enMap.get(id);
    const name = local?.name || en?.name || '';
    if (!name) continue;
    fetched.push({
      id,
      name,
      nameEn: en?.name || name,
      coins: local?.coins || en?.coins || 1,
      imageUrl: local?.imageUrl || en?.imageUrl || ''
    });
  }

  if (fetched.length > 0) {
    activeCatalog = mergeGifts(DEFAULT_GIFTS, fetched);
    if (userDataDir) {
      const target = cachePath(userDataDir);
      const tmpPath = `${target}.${process.pid}.${Date.now()}.tmp`;
      const cachePayload = {
        version: 2,
        region: targetRegion,
        language: primaryLang,
        updatedAt: Date.now(),
        gifts: activeCatalog
      };
      try {
        await fs.promises.mkdir(userDataDir, { recursive: true });
        await fs.promises.writeFile(tmpPath, JSON.stringify(cachePayload, null, 2), 'utf8');
        await fs.promises.rename(tmpPath, target);
      } catch {
        await fs.promises.unlink(tmpPath).catch(() => {});
      }
    }
  }
  return activeCatalog;
}
