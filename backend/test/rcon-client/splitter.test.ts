import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { encodePacket, PacketType } from '../../src/rcon-client/packet';
import { createSplitter } from '../../src/rcon-client/splitter';

const createPacket = (id: number, text: string) =>
	encodePacket({ id, type: PacketType.CommandResponse, payload: Buffer.from(text) });

const split = async (chunks: Buffer[]) => {
	const splitter = createSplitter();
	const packets: Buffer[] = [];
	splitter.on('data', (packet: Buffer) => packets.push(packet));
	const finished = new Promise((resolve) => splitter.on('end', resolve));
	chunks.forEach((chunk) => splitter.write(chunk));
	splitter.end();
	await finished;
	return packets;
};

describe('createSplitter', () => {
	const first = createPacket(1, 'first');
	const empty = createPacket(2, '');
	const last = createPacket(3, 'last');
	const all = Buffer.concat([first, empty, last]);

	it('splits multiple packets which arrive together', async () => {
		assert.deepEqual(await split([all]), [first, empty, last]);
	});

	it('combines packets which arrive byte by byte', async () => {
		const bytes = Array.from(all, (byte) => Buffer.from([byte]));
		assert.deepEqual(await split(bytes), [first, empty, last]);
	});

	it('finds the packets no matter where the data is cut', async () => {
		for (let i = 1; i < all.length; i++) {
			const chunks = [all.subarray(0, i), all.subarray(i)];
			assert.deepEqual(await split(chunks), [first, empty, last], `cut at byte ${i}`);
		}
	});

	it('ignores an incomplete packet at the end', async () => {
		assert.deepEqual(await split([first, last.subarray(0, -1)]), [first]);
	});
});
