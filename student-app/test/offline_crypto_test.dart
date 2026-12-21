import 'dart:math';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:flutter_test/flutter_test.dart';

/// The offline downloads write AES-CTR in blocks and later read arbitrary ranges for seeking:
/// encrypting block by block must equal one-shot encryption, and any range must decrypt on its own.
void main() {
  final cipher = AesCtr.with256bits(macAlgorithm: MacAlgorithm.empty);

  test('block-wise encrypt + random-access decrypt round trip', () async {
    final rnd = Random(7);
    final plain = Uint8List.fromList(List<int>.generate(5 * 1024 * 1024 + 123, (_) => rnd.nextInt(256)));
    final key = SecretKey(List<int>.generate(32, (i) => i));
    final nonce = List<int>.generate(16, (i) => 255 - i);

    const block = 1 << 20;
    final out = BytesBuilder();
    for (var o = 0; o < plain.length; o += block) {
      final end = min(o + block, plain.length);
      final box = await cipher.encrypt(plain.sublist(o, end), secretKey: key, nonce: nonce, keyStreamIndex: o);
      out.add(box.cipherText);
    }
    final enc = out.toBytes();
    expect(enc.length, plain.length);
    expect(enc.sublist(0, 64), isNot(plain.sublist(0, 64)));

    for (final start in [0, 1, 15, 16, 17, block - 1, block, block + 777, plain.length - 5]) {
      final end = min(start + 100000, plain.length);
      final dec = await cipher.decrypt(SecretBox(enc.sublist(start, end), nonce: nonce, mac: Mac.empty), secretKey: key, keyStreamIndex: start);
      expect(Uint8List.fromList(dec), plain.sublist(start, end), reason: 'range starting at $start');
    }
  });
}
