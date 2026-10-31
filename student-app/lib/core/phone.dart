import 'package:flutter/services.dart';

/// Indian mobile numbers are always exactly 10 digits (same rule as the server and the admin panel).
const int kPhoneLength = 10;

String digitsOnly(String v) => v.replaceAll(RegExp(r'\D'), '');

/// "+91 98765 43210", "098765-43210", "(98765) 43210"  ->  "9876543210"
String normalizePhone(String v) {
  var d = digitsOnly(v);
  if (d.length == 12 && d.startsWith('91')) {
    d = d.substring(2);
  } else if (d.length == 11 && d.startsWith('0')) {
    d = d.substring(1);
  }
  return d;
}

/// True when the text has no letters or "@", i.e. it is meant to be a mobile number.
bool looksLikePhone(String v) => RegExp(r'^[\d\s+\-().]+$').hasMatch(v.trim());

bool isValidPhone(String v) => RegExp(r'^\d{10}$').hasMatch(v);

/// For the login box that accepts a mobile number OR an e-mail:
/// while the text looks like a number it is cleaned (spaces, dashes, +91 / 0 prefix removed) and capped
/// at 10 digits; as soon as a letter or "@" appears it is left alone so e-mail addresses type normally.
class LoginIdFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final text = newValue.text;
    if (text.isEmpty || !looksLikePhone(text)) return newValue;

    var cleaned = normalizePhone(text);
    if (cleaned.length > kPhoneLength) cleaned = cleaned.substring(0, kPhoneLength);
    if (cleaned == text) return newValue;
    return TextEditingValue(text: cleaned, selection: TextSelection.collapsed(offset: cleaned.length));
  }
}

/// Mobile-number boxes: digits only; a pasted "+91 98765 43210" or "098765 43210" is cleaned to 10 digits,
/// and nothing beyond 10 digits can be typed.
class PhoneFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    var d = digitsOnly(newValue.text);
    if (d.length > kPhoneLength && d.startsWith('91')) {
      d = d.substring(2);
    } else if (d.length > kPhoneLength && d.startsWith('0')) {
      d = d.substring(1);
    }
    if (d.length > kPhoneLength) d = d.substring(0, kPhoneLength);
    if (d == newValue.text) return newValue;
    return TextEditingValue(text: d, selection: TextSelection.collapsed(offset: d.length));
  }
}
