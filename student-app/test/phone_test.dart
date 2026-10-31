import 'package:flutter_test/flutter_test.dart';
import 'package:rajbhavani_student/core/phone.dart';

String typed(String text) =>
    LoginIdFormatter().formatEditUpdate(const TextEditingValue(), TextEditingValue(text: text)).text;

void main() {
  test('pasted mobile numbers become exactly 10 digits', () {
    expect(typed('+91 98765 43210'), '9876543210');
    expect(typed('+919876543210'), '9876543210');
    expect(typed('919876543210'), '9876543210');
    expect(typed('098765-43210'), '9876543210');
    expect(typed('(98765) 43210'), '9876543210');
    expect(typed('98765 43210'), '9876543210');
  });

  test('more than 10 digits is capped', () {
    expect(typed('98765432101234'), '9876543210');
  });

  test('partial numbers stay as typed', () {
    expect(typed('98765'), '98765');
    expect(typed('9'), '9');
  });

  test('e-mail addresses are never touched', () {
    expect(typed('mayursinh@example.com'), 'mayursinh@example.com');
    expect(typed('student1'), 'student1');
    expect(typed('9876@x.com'), '9876@x.com');
  });

  test('validity', () {
    expect(isValidPhone(normalizePhone('+91 98765 43210')), isTrue);
    expect(isValidPhone('98765'), isFalse);
    expect(looksLikePhone('+91 98765 43210'), isTrue);
    expect(looksLikePhone('a@b.com'), isFalse);
  });
}
