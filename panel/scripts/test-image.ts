// Must be the FIRST import: redirects writes to a throwaway test DB when
// DATABASE_PATH is not set, so the production DB is never touched.
import './ensure-test-db';
import { readFileSync } from 'fs';
import { processUploadedImage } from '../src/image';

async function main() {
  const buffer = readFileSync('/tmp/test-image.png');
  const result = processUploadedImage(buffer, 'image/png', 'test-image.png', 'articulo-prueba');
  console.log(JSON.stringify(result, null, 2));
}

main().catch(console.error);
