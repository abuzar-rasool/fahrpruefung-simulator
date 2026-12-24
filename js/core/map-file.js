const packed = (bytes) => bytes[0] === 0x1f && bytes[1] === 0x8b;

export async function mapBytes(response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!packed(bytes)) return bytes;
  const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(plain).arrayBuffer());
}

export const mapText = async (response) => new TextDecoder().decode(await mapBytes(response));
