# QuranEnc — Terms and Policies (saved copy)

**Source:** <https://quranenc.com/> — the «Terms and Policies» panel in the site header (`#terms_modal`). QuranEnc has no separate terms URL; `quranenc.com/en/terms` returns 404. The text below is the full panel content, copied verbatim.

**Captured:** 2026-12-04
**Checked against translation:** `english_rwwad` — English Translation, Rowwad Translation Center — **version 1.0.21** (last update 2026-11-09)

> Contents of the translations can be downloaded and re-published, with the following terms and conditions:
>
> 1. No modification, addition, or deletion of the content.
> 2. Clearly referring to the publisher and the source (QuranEnc.com).
> 3. Mentioning the version number when re-publishing the translation.
> 4. Keeping the transcript information inside the document.
> 5. Notifying the source (QuranEnc.com) of any note on the translation.
> 6. Updating the translation according to the latest version issued from the source (QuranEnc.com).
> 7. Inappropriate advertisements must not be included when displaying translations of the meanings of the Noble Quran.

## كيف بنلتزم بالشروط السبعة

| الشرط | الالتزام في التطبيق |
| --- | --- |
| 1. مفيش تعديل | النص بيتنقل حرفيًا من مصدرهم، ومن غير أي تحرير. |
| 2. ذكر الناشر والمصدر | في شاشة المصادر، وجنب الترجمة نفسها: الناشر (Rowwad Translation Center) والمصدر (QuranEnc.com). |
| 3. رقم النسخة | `1.0.21` مكتوب في شاشة المصادر، وفي بلوك المصدر جوه ملف البيانات. |
| 4. معلومات المصدر جوه الملف | ملف `data/translation/en.json` بيحمل بلوك `_source` بالعنوان والناشر والمصدر والنسخة وتاريخ التحديث. |
| 5. أي ملاحظة تتبعت للمصدر | ملاحظات الترجمة بتتبعت لـ QuranEnc. |
| 6. التحديث لآخر نسخة | بنقارن رقم النسخة اللي عندنا برقم النسخة المنشور عندهم؛ لو اتغيّر بنحدّث. |
| 7. مفيش إعلانات | التطبيق مافيهوش أي إعلانات أصلًا. |

## عند التحديث

شوف نسخة الترجمة الحالية من `https://quranenc.com/api/v1/translations/list` (الحقل `version` للمفتاح `english_rwwad`)، وقارنها بـ `1.0.21`. لو اتغيّرت، نزّل النسخة الجديدة من `database_url` وابني البيانات تاني، وحدّث رقم النسخة في الملف ده وفي شاشة المصادر.
