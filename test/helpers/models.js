import fs from 'node:fs';
import { unpackModels } from '../../js/render/model-files.js';

const file = fs.readFileSync(new URL('../../assets/models.bin', import.meta.url));
await unpackModels(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
