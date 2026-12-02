import { scriptError } from './errors.ts';

export interface RegistryVersion {
  readonly peerDependencies: Readonly<Record<string, string>>;
}

export interface RegistryPackage {
  readonly exists: boolean;
  readonly versions: ReadonlyMap<string, RegistryVersion>;
  readonly distTags: Readonly<Record<string, string>>;
}

const ATTEMPTS = 3;

const registryUrl = (): string =>
  (process.env.npm_config_registry ?? 'https://registry.npmjs.org').replace(/\/+$/, '');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const stringRecord = (value: unknown): Readonly<Record<string, string>> =>
  isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )
    : {};

const delay = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Reads a package's published versions (read-only GET of the abbreviated packument). A missing
 * package is not an error. Retries network failures, 429 and 5xx responses.
 */
export const fetchRegistryPackage = async (name: string): Promise<RegistryPackage> => {
  const url = `${registryUrl()}/${name.replace('/', '%2f')}`;
  let lastFailure = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, { headers: { accept: 'application/vnd.npm.install-v1+json' } });
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
      await delay(attempt * 1000);
      continue;
    }
    if (response.status === 404) {
      return { exists: false, versions: new Map(), distTags: {} };
    }
    if (response.ok) {
      const body: unknown = await response.json();
      if (!isRecord(body)) {
        throw scriptError(
          'RegistryUnavailable',
          'read registry metadata',
          { name, url },
          'not a JSON object',
        );
      }
      const versions = isRecord(body.versions) ? Object.entries(body.versions) : [];
      return {
        exists: true,
        versions: new Map(
          versions.map(([version, data]): [string, RegistryVersion] => [
            version,
            { peerDependencies: stringRecord(isRecord(data) ? data.peerDependencies : undefined) },
          ]),
        ),
        distTags: stringRecord(body['dist-tags']),
      };
    }
    lastFailure = `HTTP ${response.status}`;
    if (response.status !== 429 && response.status < 500) {
      break;
    }
    await delay(attempt * 1000);
  }
  throw scriptError('RegistryUnavailable', 'read registry metadata', { name, url }, lastFailure);
};
