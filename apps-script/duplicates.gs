/**
 * منع تكرار التسجيل بنفس الهوية + تعديل الطلب السابق
 * ------------------------------------------------------------
 * طريقة التركيب (مرة واحدة):
 * 1) من الشيت: الإضافات ← Apps Script ← (+) ملف جديد ← Script ← سمّيه duplicates
 *    والصقي هذا الملف كاملًا فيه.
 * 2) في دالة submitCourse (الموجودة عندك أصلًا) أضيفي أول سطر داخلها:
 *        var dupStop = dupGuard_(p); if (dupStop) return dupStop;
 *    (غيّري p لاسم المتغيّر الأول في الدالة إذا كان مختلفًا، مثل data أو payload)
 * 3) إذا كانت doPost فيها قائمة بأسماء الدوال المسموحة، أضيفي لها:
 *        checkIdentity , editRegistration
 * 4) نشر ← إدارة عمليات النشر ← ✎ ← الإصدار: إصدار جديد ← نشر
 *    (بدون إصدار جديد ما يشتغل التعديل على الموقع)
 *
 * القواعد:
 * - نفس رقم الهوية + نفس الدورة + طلب فعّال  ← يُمنع التسجيل الجديد.
 *   "فعّال" = حالته ليست (ملغي / بانتظار الدفع) وموعد الدورة لم يمضِ.
 *   (بعد انتهاء الدورة يقدر نفس الشخص يسجل نفس الدورة مرة ثانية، مثل التجديد)
 * - دورات مختلفة لنفس الشخص مسموحة.
 * - طلب قديم "بانتظار الدفع" بنفس الهوية والدورة ← يُلغى تلقائيًا ويُكتب
 *   في "تنبيه تكرار" أنه استُبدل بالطلب الأحدث (دمج تلقائي).
 * - إعادة إرسال نفس الطلب (نفس رمز الطلب) لا تنشئ صفًا جديدًا.
 * - التعديل يحتاج تطابق رقم الهوية + رقم الجوال المسجّل.
 *   يحدّث البيانات الشخصية في كل طلبات الشخص الفعّالة، ويغيّر الموعد في الطلب المختار.
 *   تغيير الموعد لطلب "مؤكد" يحوّل حالته إلى "مراجعة · تعديل موعد" لتراجعه المنسقة.
 */

var DUP_SHEET = 'التسجيلات';
var DUP_TZ = 'Asia/Riyadh';
var DUP_ADMIN_EMAIL = ''; // فارغ = إيميل صاحب السكربت

function dupTable_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(DUP_SHEET);
  var data = sh.getDataRange().getValues();
  var head = data[0].map(function (h) { return String(h).trim(); });
  return { sh: sh, data: data, col: function (name) { return head.indexOf(name); } };
}

function dupDigits_(v) {
  return String(v == null ? '' : v)
    .replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
    .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
    .replace(/\D/g, '');
}
function dupMobile_(v) { return dupDigits_(v).slice(-9); }
function dupToday_() { return Utilities.formatDate(new Date(), DUP_TZ, 'yyyy-MM-dd'); }

function dupRow_(t, row) {
  var g = function (name) { var i = t.col(name); return i < 0 ? '' : row[i]; };
  var sessKey = String(g('رموز المواعيد') || '');
  var m = sessKey.match(/\d{4}-\d{2}-\d{2}/);
  var reg = g('وقت التسجيل'), regMs = null;
  if (reg instanceof Date) regMs = reg.getTime();
  else { var d = String(reg).match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/); if (d) regMs = new Date(+d[1], +d[2] - 1, +d[3]).getTime(); }
  return {
    ref: String(g('رقم الطلب') || ''),
    order: String(g('رقم التسجيل الموحد') || ''),
    status: String(g('حالة التسجيل') || '').trim(),
    code: String(g('رموز الدورات') || '').trim().toUpperCase(),
    id: dupDigits_(g('رقم الهوية / الإقامة')),
    mobile: dupMobile_(g('رقم الجوال')),
    key: String(g('رمز الطلب') || ''),
    sessKey: sessKey,
    sessLabel: String(g('المواعيد') || ''),
    date: m ? m[0] : '',
    provider: String(g('جهة الشهادة') || '').trim(),
    attendance: String(g('طريقة الحضور') || '').trim(),
    regMs: regMs
  };
}

function dupActive_(r) {
  if (!r.code || r.code === 'OTHER' || r.code.indexOf(',') > -1) return false;
  if (/^ملغي/.test(r.status) || r.status === 'بانتظار الدفع') return false;
  if (r.date) return r.date >= dupToday_();
  return r.regMs == null || (Date.now() - r.regMs) < 120 * 864e5;
}

function dupSet_(t, rowIndex, name, value) {
  var i = t.col(name);
  if (i < 0) return false;
  t.sh.getRange(rowIndex + 1, i + 1).setValue(value);
  t.data[rowIndex][i] = value;
  return true;
}

/** يناديها الموقع قبل الانتقال من صفحة البيانات. لا تكتب شيئًا في الشيت. */
function checkIdentity(q) {
  q = q || {};
  var id = dupDigits_(q.nationalId), mob = dupMobile_(q.mobile);
  var codes = (q.codes || []).map(function (c) { return String(c).toUpperCase(); });
  var res = { ok: true, idCheck: true, verified: false, conflicts: [] };
  if (id.length !== 10 || !codes.length) return res;
  var t = dupTable_(), allMatch = true;
  for (var i = 1; i < t.data.length; i++) {
    var r = dupRow_(t, t.data[i]);
    if (r.id !== id || codes.indexOf(r.code) < 0 || !dupActive_(r)) continue;
    if (q.orderKey && r.key === q.orderKey) continue;
    var ok = !!mob && r.mobile === mob;
    allMatch = allMatch && ok;
    res.conflicts.push(ok
      ? { ref: r.ref, code: r.code, status: r.status, sessKey: r.sessKey, sessLabel: r.sessLabel }
      : { code: r.code });
  }
  // بيانات الطلب السابق تظهر فقط إذا تطابق الجوال مع كل الطلبات
  res.verified = res.conflicts.length > 0 && allMatch;
  if (!res.verified) res.conflicts = res.conflicts.map(function (c) { return { code: c.code }; });
  return res;
}

/** أول سطر في submitCourse. يرجع null إذا التسجيل مسموح. */
function dupGuard_(p) {
  if (!p || p.other || p.action) return null;
  var id = dupDigits_(p.nationalId), code = String(p.code || '').toUpperCase();
  if (id.length !== 10 || !code) return null;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var t = dupTable_();
    for (var i = 1; i < t.data.length; i++) {
      var r = dupRow_(t, t.data[i]);
      if (r.id !== id || r.code !== code) continue;
      if (p.orderKey && r.key === p.orderKey && !/^ملغي/.test(r.status)) {
        return { ok: true, ref: r.ref, orderId: r.order || r.ref, repeated: true };
      }
      if (r.status === 'بانتظار الدفع') {
        dupSet_(t, i, 'حالة التسجيل', 'ملغي');
        var ni = t.col('تنبيه تكرار'), old = ni < 0 ? '' : String(t.data[i][ni] || '');
        dupSet_(t, i, 'تنبيه تكرار', (old ? old + ' · ' : '') + 'استُبدل بطلب أحدث (دمج تلقائي)');
        continue;
      }
      if (dupActive_(r)) return { ok: false, error: 'duplicate', ref: r.ref, code: code };
    }
    return null;
  } finally {
    lock.releaseLock();
  }
}

/** زر "تحديث بياناتي" في الموقع. */
function editRegistration(p) {
  p = p || {};
  var id = dupDigits_(p.nationalId), mob = dupMobile_(p.mobile), ref = String(p.ref || '');
  if (id.length !== 10 || !mob || !ref) return { ok: false, error: 'not_allowed' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var t = dupTable_(), at = -1, r = null;
    for (var i = 1; i < t.data.length; i++) {
      var x = dupRow_(t, t.data[i]);
      if (x.ref === ref) { at = i; r = x; break; }
    }
    if (!r || r.id !== id || r.mobile !== mob || !dupActive_(r)) return { ok: false, error: 'not_allowed' };

    var changes = [], review = false;
    var fields = {
      'الاسم بالعربية': p.nameAr, 'الاسم بالإنجليزية': p.nameEn, 'البريد الإلكتروني': p.email,
      'الجنسية': p.nationality, 'الفئة المهنية': p.category, 'التخصص': p.specialty,
      'جهة العمل / الدراسة': p.workplace
    };
    // البيانات الشخصية: كل طلبات نفس الشخص الفعّالة
    for (var j = 1; j < t.data.length; j++) {
      var y = dupRow_(t, t.data[j]);
      if (y.id !== id || y.mobile !== mob || !dupActive_(y)) continue;
      Object.keys(fields).forEach(function (name) {
        var v = String(fields[name] == null ? '' : fields[name]).trim(), c = t.col(name);
        if (!v || c < 0 || String(t.data[j][c]).trim() === v) return;
        if (j === at) changes.push(name + ': ' + t.data[j][c] + ' ← ' + v);
        dupSet_(t, j, name, v);
      });
    }

    // الموعد: فقط في الطلب المختار ولنفس الدورة
    if (p.sessionKey && p.sessionKey !== r.sessKey && String(p.code || '').toUpperCase() === r.code) {
      var provDiff = p.provider && r.provider && p.provider !== r.provider;
      var attDiff = p.attendance && r.attendance && p.attendance !== r.attendance;
      if (provDiff || attDiff) return { ok: false, error: 'price_change' };
      changes.push('الموعد: ' + r.sessLabel + ' ← ' + p.sessionLabel);
      dupSet_(t, at, 'المواعيد', p.sessionLabel);
      dupSet_(t, at, 'رموز المواعيد', p.sessionKey);
      if (r.status === 'مؤكد') { dupSet_(t, at, 'حالة التسجيل', 'مراجعة · تعديل موعد'); review = true; }
    }

    if (changes.length) {
      var stamp = Utilities.formatDate(new Date(), DUP_TZ, 'yyyy/MM/dd HH:mm');
      var nc = t.col('ملاحظات'), oldN = nc < 0 ? '' : String(t.data[at][nc] || '');
      dupSet_(t, at, 'ملاحظات', (oldN ? oldN + '\n' : '') + '✎ تعديل من المتدرب ' + stamp + ': ' + changes.join(' | '));
      try {
        MailApp.sendEmail({
          to: DUP_ADMIN_EMAIL || Session.getEffectiveUser().getEmail(),
          subject: 'تعديل طلب ' + ref + (review ? ' · يحتاج مراجعة الموعد' : ''),
          body: 'عدّل المتدرب طلبه ' + ref + ' (' + r.code + '):\n\n' + changes.join('\n') +
            (review ? '\n\nالحالة صارت "مراجعة · تعديل موعد" — غيّريها إلى مؤكد بعد التحقق.' : '')
        });
      } catch (e) {}
    }
    return { ok: true, ref: ref, review: review, changes: changes.length };
  } finally {
    lock.releaseLock();
  }
}
