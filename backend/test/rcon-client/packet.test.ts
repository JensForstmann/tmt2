import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodePacket, encodePacket, PacketType } from '../../src/rcon-client/packet';

// size (without the size field itself), id, type, payload, two null bytes
const STATUS_COMMAND = Buffer.from(
	'10000000' + '07000000' + '02000000' + '737461747573' + '0000',
	'hex'
);
const EMPTY_RESPONSE = Buffer.from('0a000000' + 'ffffffff' + '00000000' + '0000', 'hex');

describe('encodePacket', () => {
	it('encodes a command', () => {
		assert.deepEqual(
			encodePacket({ id: 7, type: PacketType.Command, payload: Buffer.from('status') }),
			STATUS_COMMAND
		);
	});

	it('encodes an empty payload and a negative id', () => {
		assert.deepEqual(
			encodePacket({ id: -1, type: PacketType.CommandResponse, payload: Buffer.alloc(0) }),
			EMPTY_RESPONSE
		);
	});
});

describe('decodePacket', () => {
	it('decodes a command', () => {
		assert.deepEqual(decodePacket(STATUS_COMMAND), {
			id: 7,
			type: PacketType.Command,
			payload: Buffer.from('status'),
		});
	});

	it('decodes an empty payload and a negative id', () => {
		assert.deepEqual(decodePacket(EMPTY_RESPONSE), {
			id: -1,
			type: PacketType.CommandResponse,
			payload: Buffer.alloc(0),
		});
	});
});
