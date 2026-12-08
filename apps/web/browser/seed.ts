// biome-ignore-all lint/style/useNamingConvention: SQL column names are snake_case.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  addDays,
  type LocalDate,
  todayIn,
} from '../src/shared/time/local-date.ts';
import {
  type Location,
  locationPlaceLabel,
} from '../src/shared/weather/location.ts';
import { styleNoteFor } from './fake-claude.ts';
import { registerPhoto } from './fake-openai.ts';

/** Photo files already written, by name. */
const writes = new Map<string, Promise<void>>();
/** A wardrobe without a location keeps Berlin time, as the app does. */
const timeZone = 'Europe/Berlin';

/** As the app stores an access code: the SHA-256 of the trimmed code. */
const codeDigest = (code: string) =>
  new Bun.CryptoHasher('sha256').update(code.trim()).digest('hex');

/**
 * Made-up wardrobes for the browser journeys. Each test asks for a wardrobe of
 * its own, so tests can change it freely, run in parallel, and retry. A
 * wardrobe belongs to a new family member with an invitation code, which the
 * test redeems through the app's own sign-in.
 */

export type Scenario =
  /** Six pieces, the saved outfit "Blue and navy", and that outfit planned for today. */
  | 'planned'
  /** As `planned`, with the Blue Oxford shirt back from the wash today. */
  | 'returned'
  /** As `planned`, with the shirt and chinos worn since their last wash. */
  | 'worn'
  /** As `planned`, with today's plan worn already. */
  | 'dressed'
  /** As `planned`, with the shirt worn yesterday and planned for tomorrow too, so today's wear uses it up. */
  | 'projected'
  /** As `planned`, with a grey tee planned under the shirt that has left the wardrobe. */
  | 'unavailable'
  /** Three unlogged days, the first with an occasion note, after a day worn in Blue and navy. */
  | 'gap'
  /** As `planned`, with two photographed garments read and waiting for review. */
  | 'review'
  /** As `planned`, with the saved outfits "Plain", whose pieces have no photo, and "Given away", whose piece has left. */
  | 'collages'
  /** Nothing in the wardrobe and nothing logged. */
  | 'empty';

export type SeededWardrobe = {
  readonly code: string;
  readonly memberId: string;
  readonly today: string;
};

type Sql = InstanceType<typeof Bun.SQL>;

type Piece = {
  readonly key: string;
  readonly name: string;
  readonly category: string;
  readonly slot: string;
  readonly hex: string;
  readonly photo?: string;
  readonly status?: 'active' | 'review' | 'retired';
};

const pieces: ReadonlyArray<Piece> = [
  {
    key: 'chinos',
    name: 'Navy chinos',
    category: 'trousers',
    slot: 'bottom',
    hex: '#24364b',
  },
  {
    key: 'blue',
    name: 'Blue Oxford shirt',
    category: 'shirt',
    slot: 'top',
    hex: '#336699',
    photo: '#536e8a',
  },
  {
    key: 'white',
    name: 'White cotton shirt',
    category: 'shirt',
    slot: 'top',
    hex: '#eeeeee',
  },
  {
    key: 'trainers',
    name: 'White trainers',
    category: 'shoes',
    slot: 'shoes',
    hex: '#f5f5f5',
  },
  {
    key: 'bag',
    name: 'Tan leather bag',
    category: 'handbag',
    slot: 'bag',
    hex: '#b5835a',
  },
  {
    key: 'dress',
    name: 'Green linen dress',
    category: 'dress',
    slot: 'dress',
    hex: '#4f6b4a',
  },
];

const retiredTee: Piece = {
  key: 'tee',
  name: 'Grey tee',
  category: 't-shirt',
  slot: 'under',
  hex: '#888888',
  status: 'retired',
};

const awaitingReview: ReadonlyArray<Piece> = [
  {
    key: 'striped',
    name: 'Striped linen shirt',
    category: 'shirt',
    slot: 'top',
    hex: '#c9d6e3',
    photo: '#9fb4c9',
    status: 'review',
  },
  {
    key: 'jacket',
    name: 'Olive field jacket',
    category: 'jacket',
    slot: 'over',
    hex: '#556b2f',
    photo: '#556b2f',
    status: 'review',
  },
];

/** A garment photo: a shirt on a light background, as a phone might take it. */
const photo = (fill: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 300 400"><rect width="300" height="400" fill="#eee9df"/><path d="M100 60 40 110 65 160 95 145 95 330 205 330 205 145 235 160 260 110 200 60 175 90 125 90Z" fill="${fill}"/></svg>`,
    ),
  )
    .jpeg()
    .toBuffer();

const storePhoto = async (
  mediaDirectory: string,
  fill: string,
  journey: string | undefined,
) => {
  const bytes = await photo(fill);
  const digest = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  if (journey !== undefined) {
    registerPhoto(digest, journey);
  }
  const key = `${digest}.jpg`;
  // Wardrobes share photos, and rewriting a file empties it for a moment
  // while another test may be loading it, so each is written once.
  let write = writes.get(key);
  if (write === undefined) {
    write = mkdir(mediaDirectory, { recursive: true }).then(() =>
      writeFile(join(mediaDirectory, key), bytes),
    );
    writes.set(key, write);
  }
  await write;
  return { key, bytes: bytes.byteLength };
};

type Owner = {
  readonly id: string;
  /** The test the wardrobe's image requests belong to; see fake-openai.ts. */
  readonly journey: string | undefined;
};

/**
 * A photo of the piece's colour. A wardrobe of its own journey gets photos no
 * other wardrobe has, so its collages are its own too.
 */
const photoFill = (piece: Piece, owner: Owner) =>
  owner.journey === undefined || piece.photo === undefined
    ? piece.photo
    : `#${crypto.randomUUID().replaceAll('-', '').slice(0, 6)}`;

const insertPiece = async (
  sql: Sql,
  mediaDirectory: string,
  owner: Owner,
  piece: Piece,
): Promise<string> => {
  const ownerId = owner.id;
  const id = crypto.randomUUID();
  const status = piece.status ?? 'active';
  await sql`
    insert into garment (owner_id, id, status, name, category, slots, colors, material, image_choice, retired_at)
    values (${ownerId}, ${id}, ${status}::garment_status, ${piece.name}, ${piece.category},
      ${`{${piece.slot}}`}::text::garment_slot[], ${JSON.stringify([{ hex: piece.hex }])}::text::jsonb,
      'Cotton', 'original', ${status === 'retired' ? new Date() : null})
  `;
  const fill = photoFill(piece, owner);
  if (fill !== undefined) {
    const stored = await storePhoto(mediaDirectory, fill, owner.journey);
    await sql`
      insert into garment_image (garment_id, kind, storage_key, mime, width, height, bytes)
      values (${id}, 'original', ${stored.key}, 'image/jpeg', 600, 800, ${stored.bytes})
    `;
  }
  return id;
};

const wear = (
  sql: Sql,
  ownerId: string,
  wornOn: string,
  entries: ReadonlyArray<{ readonly slot: string; readonly garmentId: string }>,
) =>
  Promise.all(
    entries.map(
      (entry) => sql`
        insert into wear_log (owner_id, worn_on, garment_id, slot, source)
        values (${ownerId}, ${wornOn}, ${entry.garmentId}, ${entry.slot}::garment_slot, 'proposed')
      `,
    ),
  );

const plan = (
  sql: Sql,
  ownerId: string,
  forDate: string,
  entries: ReadonlyArray<{ readonly slot: string; readonly garmentId: string }>,
) => sql`
  insert into day_plan (owner_id, for_date, entries)
  values (${ownerId}, ${forDate}, ${JSON.stringify(entries)}::text::jsonb)
`;

const addMember = async (sql: Sql, scenario: Scenario, name: string) => {
  const memberId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const code = `browser-${scenario}-${crypto.randomUUID()}`;
  await sql`insert into "user" (id, name, email) values (${userId}, ${name}, ${`${userId}@accounts.invalid`})`;
  await sql`insert into member (id, user_id, name) values (${memberId}, ${userId}, ${name})`;
  await sql`
    insert into access_code (digest, member_id, kind, expires_at)
    values (${codeDigest(code)}, ${memberId}, 'invitation', now() + interval '1 hour')
  `;
  return { memberId, code };
};

const berlin: Location = {
  name: 'Berlin',
  region: 'Berlin',
  country: 'Germany',
  latitude: 52.52,
  longitude: 13.41,
  timezone: timeZone,
};

/**
 * Berlin as the place to dress for, with a mild forecast fetched today, so
 * suggestions can run and the app has no reason to ask Open-Meteo.
 */
const dressForBerlin = async (sql: Sql, ownerId: string, today: LocalDate) => {
  await sql`
    insert into settings (id, owner_id, location, style_note)
    values (${ownerId}, ${ownerId}, ${JSON.stringify(berlin)}::text::jsonb, ${styleNoteFor(ownerId)})
  `;
  const label = locationPlaceLabel(berlin);
  for (let offset = -1; offset <= 7; offset += 1) {
    await sql`
      insert into weather_day (owner_id, for_date, issued_on, location_label, high, low,
        precipitation_probability, precipitation_mm, wind_kmh, weather_code)
      values (${ownerId}, ${addDays(today, offset)}, ${today}, ${label}, 18, 11, 10, 0, 12, 1)
    `;
  }
};

export const seedWardrobe = async (
  sql: Sql,
  mediaDirectory: string,
  scenario: Scenario,
  options: { readonly name?: string; readonly journey?: string } = {},
): Promise<SeededWardrobe> => {
  const today = todayIn(timeZone);
  const { memberId, code } = await addMember(
    sql,
    scenario,
    options.name ?? 'Alex',
  );
  const owner: Owner = { id: memberId, journey: options.journey };
  await dressForBerlin(sql, memberId, today);
  if (scenario === 'empty') {
    return { code, memberId, today };
  }
  const ids = new Map<string, string>();
  for (const piece of pieces) {
    ids.set(piece.key, await insertPiece(sql, mediaDirectory, owner, piece));
  }
  const id = (key: string) => ids.get(key) ?? '';
  const blueAndNavy = [
    { slot: 'bottom', garmentId: id('chinos') },
    { slot: 'top', garmentId: id('blue') },
  ];
  await sql`
    insert into saved_outfit (owner_id, name, entries)
    values (${memberId}, 'Blue and navy', ${JSON.stringify(blueAndNavy)}::text::jsonb)
  `;
  if (scenario === 'gap') {
    await wear(sql, memberId, addDays(today, -4), blueAndNavy);
    await sql`
      insert into day_note (owner_id, for_date, occasion)
      values (${memberId}, ${addDays(today, -3)}, 'Team offsite')
    `;
    return { code, memberId, today };
  }
  const todayPlan =
    scenario === 'unavailable'
      ? [
          ...blueAndNavy,
          {
            slot: 'under',
            garmentId: await insertPiece(
              sql,
              mediaDirectory,
              owner,
              retiredTee,
            ),
          },
        ]
      : blueAndNavy;
  await plan(sql, memberId, today, todayPlan);
  if (scenario === 'review') {
    for (const piece of awaitingReview) {
      await insertPiece(sql, mediaDirectory, owner, piece);
    }
  }
  if (scenario === 'collages') {
    const tee = await insertPiece(sql, mediaDirectory, owner, retiredTee);
    const outfits = [
      {
        name: 'Plain',
        entries: [
          { slot: 'bottom', garmentId: id('chinos') },
          { slot: 'top', garmentId: id('white') },
        ],
      },
      { name: 'Given away', entries: [{ slot: 'under', garmentId: tee }] },
    ];
    for (const outfit of outfits) {
      await sql`
        insert into saved_outfit (owner_id, name, entries)
        values (${memberId}, ${outfit.name}, ${JSON.stringify(outfit.entries)}::text::jsonb)
      `;
    }
  }
  if (scenario === 'dressed') {
    await wear(sql, memberId, today, blueAndNavy);
  }
  if (scenario === 'returned') {
    await sql`
      update garment set laundry_started_on = ${addDays(today, -4)}, laundry_ready_on = ${today}
      where id = ${id('blue')}
    `;
  }
  if (scenario === 'projected') {
    await wear(sql, memberId, addDays(today, -1), [
      { slot: 'top', garmentId: id('blue') },
    ]);
    await plan(sql, memberId, addDays(today, 1), blueAndNavy);
  }
  if (scenario === 'worn') {
    await wear(sql, memberId, addDays(today, -2), [
      { slot: 'top', garmentId: id('blue') },
    ]);
    await wear(sql, memberId, addDays(today, -1), [
      { slot: 'bottom', garmentId: id('chinos') },
    ]);
  }
  return { code, memberId, today };
};

const samUserId = '5a3e0000-0000-4000-8000-000000000001';
const samMemberId = '5a3e0000-0000-4000-8000-000000000002';

/**
 * Makes the member an administrator, as David is, beside a second
 * administrator, Sam, whose wardrobe the first may only look at.
 */
export const promoteToAdmin = async (sql: Sql, memberId: string) => {
  await sql`update member set admin = true where id = ${memberId}`;
  // Fixed ids let parallel tests add Sam at once without adding two.
  await sql`insert into "user" (id, name, email) values (${samUserId}, 'Sam', ${`${samUserId}@accounts.invalid`}) on conflict do nothing`;
  await sql`insert into member (id, user_id, name, admin) values (${samMemberId}, ${samUserId}, 'Sam', true) on conflict do nothing`;
};
