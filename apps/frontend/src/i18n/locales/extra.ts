/**
 * Texts for the feature pack (driver sheet, checklists, partners, quotes, calendar, 2FA,
 * integrations, GDPR, Turkish). Deep-merged into each language at start-up.
 */
const fr = {
  enums: {
    lang: { tr: 'Turc' },
    quoteKind: { QUOTE: 'Devis', INVOICE: 'Facture' },
    quoteStatus: { DRAFT: 'Brouillon', SENT: 'Envoyé', ACCEPTED: 'Accepté', PAID: 'Payé', CANCELLED: 'Annulé' },
  },
  driver: {
    title: 'Feuille chauffeur', help: 'Transferts du jour et arrivées sans transfert enregistré, à transmettre aux chauffeurs.',
    download: 'Télécharger le PDF', copy: 'Copier pour WhatsApp', copied: 'Copié', missing: 'Arrivées sans transfert enregistré',
    none: 'Aucun transfert ce jour.', pax: 'pers.',
  },
  checklist: {
    apply: 'Appliquer la checklist du parcours', applied: '{{count}} tâche(s) ajoutée(s)', title: 'Checklists par parcours',
    help: 'Tâches créées automatiquement quand un parcours est choisi pour un client. L’échéance est calculée en jours avant le premier rendez-vous.',
    item: 'Tâche', daysBefore: 'Jours avant', addItem: 'Ajouter une tâche', key: 'Clé',
  },
  partner: {
    title: 'Partenaire', link: 'Lier un partenaire', unlink: 'Délier', none: 'Aucun partenaire lié.', open: 'Ouvrir la fiche',
    copyTravel: 'Copier vols, hôtel et transferts vers le partenaire', copied: 'Copié : {{flights}} vol(s), {{accommodation}} hébergement(s), {{transfers}} transfert(s)',
  },
  quote: {
    title: 'Devis et factures', newQuote: 'Nouveau devis', newInvoice: 'Nouvelle facture', number: 'Numéro', kind: 'Type', total: 'Total',
    items: 'Lignes', description: 'Description', quantity: 'Qté', unitPrice: 'Prix unitaire', addLine: 'Ajouter une ligne', discount: 'Remise',
    subtotal: 'Sous-total', issueDate: 'Date', dueDate: 'Échéance', toInvoice: 'Convertir en facture', language: 'Langue du document',
    none: 'Aucun devis ni facture.', note: 'Documents administratifs : faites valider le format légal (TVA/KDV, mentions obligatoires) par votre comptable.',
  },
  calendar: {
    title: 'Synchronisation du calendrier',
    help: 'Ajoutez ce lien dans Google Agenda (« À partir de l’URL »), Apple Calendrier ou Outlook. Les événements n’affichent que la référence du client, jamais son nom.',
    create: 'Créer mon lien', rotate: 'Générer un nouveau lien', revoke: 'Désactiver', copy: 'Copier le lien', active: 'Lien actif',
    shownOnce: 'Copiez ce lien maintenant : il ne sera plus affiché.',
  },
  mfa: {
    title: 'Double authentification (2FA)', enabled: 'Activée', disabled: 'Désactivée', setup: 'Activer la 2FA',
    scan: 'Scannez ce QR code avec Google Authenticator, Microsoft Authenticator ou Authy, puis saisissez le code à 6 chiffres.',
    code: 'Code à 6 chiffres', enable: 'Confirmer', disable: 'Désactiver la 2FA', recovery: 'Codes de secours',
    recoveryHelp: 'Conservez ces codes en lieu sûr. Chacun permet une seule connexion si vous perdez votre téléphone.',
    loginCode: 'Code de vérification', loginHelp: 'Saisissez le code de votre application d’authentification, ou un code de secours.',
    verify: 'Vérifier', required: 'L’administrateur exige la double authentification. Activez-la pour continuer.',
    requireAll: 'Exiger la 2FA pour tous les utilisateurs', requireHelp: 'Activez d’abord la 2FA sur votre propre compte.',
    reset: 'Réinitialiser la 2FA', secretManual: 'Clé à saisir manuellement', security: 'Sécurité',
  },
  leads: {
    title: 'Sources des demandes (12 derniers mois)', source: 'Source', total: 'Demandes', converted: 'Converties', rate: 'Taux de conversion', cancelled: 'Annulées',
  },
  integrations: {
    title: 'Intégrations et rappels', email: 'E-mail (SMTP)', whatsapp: 'WhatsApp Business API', whatsappInbound: 'Réception des messages WhatsApp',
    webhook: 'Formulaire du site (webhook)', scheduler: 'Rappels automatiques', on: 'Configuré', off: 'Non configuré',
    envHelp: 'Ces connexions se configurent dans le fichier .env du serveur (voir le README).', webhookUrl: 'Adresse à donner au formulaire',
    testEmail: 'Envoyer un e-mail de test', testSent: 'E-mail de test envoyé à {{to}}', runNow: 'Lancer les rappels maintenant', ran: 'Rappels exécutés',
    reminders: 'Rappels', digestHour: 'Heure du résumé quotidien (e-mail)', flightHours: 'Rappel de vol (heures avant le départ)',
    templateKey: 'Modèle de message du rappel', waTemplate: 'Modèle WhatsApp approuvé (facultatif)',
    waTemplateHelp: 'Nécessaire pour écrire à un client qui n’a pas écrit depuis 24 h. Paramètres : {{1}} prénom, {{2}} vol, {{3}} date de départ.',
    log: 'Historique des envois', channel: 'Canal', recipient: 'Destinataire',
  },
  consent: {
    field: 'Accepte les rappels automatiques (WhatsApp / e-mail)',
    hint: 'Sans consentement, le rappel de vol est ajouté aux tâches pour un envoi manuel.',
  },
  waApi: { send: 'Envoyer via WhatsApp Business', sent: 'Message envoyé', inbound: 'Reçu' },
  auth: { showPassword: 'Afficher le mot de passe', hidePassword: 'Masquer le mot de passe' },
  gdpr: {
    title: 'RGPD et conservation', export: 'Exporter les données (RGPD)', anonymise: 'Anonymiser', anonymiseTitle: 'Anonymiser ce client',
    anonymiseWarn: 'Action irréversible : nom, coordonnées, documents, notes et échanges sont supprimés ; seules des données statistiques anonymes restent. Vérifiez d’abord les obligations de conservation (factures, dossier médical).',
    typeRef: 'Tapez la référence {{ref}} pour confirmer', retention: 'Durée de conservation (années)',
    candidates: 'Dossiers ayant dépassé la durée de conservation', anonymised: 'Anonymisé', none: 'Aucun dossier à traiter.',
  },
  errors: {
    mfa_expired: 'Délai dépassé. Reconnectez-vous.', invalid_mfa_code: 'Code incorrect.', mfa_setup_required: 'Activez la double authentification pour continuer.',
    enable_mfa_first: 'Activez d’abord la 2FA sur votre propre compte.', email_not_configured: 'L’envoi d’e-mails n’est pas configuré.', email_send_failed: 'Échec de l’envoi de l’e-mail : vérifiez SMTP_URL (serveur, identifiant, mot de passe).', mfa_already_enabled: 'La double authentification est déjà activée.', mfa_setup_not_started: 'Commencez d’abord la configuration de la double authentification.', mfa_not_enabled: 'La double authentification n’est pas activée.', invalid_reference: 'Un élément lié n’existe plus (médecin, salle ou client). Rechargez la page.', payload_too_large: 'Les données envoyées sont trop volumineuses.', too_big: 'Valeur trop longue ou trop grande.', invalid_enum_value: 'Choisissez une valeur dans la liste.',
    whatsapp_not_configured: 'WhatsApp Business n’est pas configuré.', whatsapp_window_closed: 'Le client n’a pas écrit depuis 24 h : WhatsApp n’autorise qu’un modèle approuvé.',
    whatsapp_send_failed: 'Échec de l’envoi WhatsApp.', no_phone: 'Aucun numéro de téléphone.', cannot_link_self: 'Un client ne peut pas être son propre partenaire.',
    no_partner: 'Aucun partenaire lié.', no_pathway: 'Choisissez d’abord un parcours de soins.', reference_mismatch: 'La référence ne correspond pas.',
    already_anonymised: 'Ce client est déjà anonymisé.', client_anonymised: 'Ce dossier est anonymisé et ne peut plus être modifié.',
  },
};

type Extra = typeof fr;

const en: Extra = {
  enums: {
    lang: { tr: 'Turkish' },
    quoteKind: { QUOTE: 'Quote', INVOICE: 'Invoice' },
    quoteStatus: { DRAFT: 'Draft', SENT: 'Sent', ACCEPTED: 'Accepted', PAID: 'Paid', CANCELLED: 'Cancelled' },
  },
  driver: {
    title: 'Driver sheet', help: 'The day’s transfers, plus arrivals with no transfer recorded, ready to send to the drivers.',
    download: 'Download PDF', copy: 'Copy for WhatsApp', copied: 'Copied', missing: 'Arrivals with no transfer recorded',
    none: 'No transfers on this day.', pax: 'pax',
  },
  checklist: {
    apply: 'Apply the pathway checklist', applied: '{{count}} task(s) added', title: 'Pathway checklists',
    help: 'Tasks created automatically when a pathway is chosen for a client. The due date is counted in days before the first appointment.',
    item: 'Task', daysBefore: 'Days before', addItem: 'Add task', key: 'Key',
  },
  partner: {
    title: 'Partner', link: 'Link a partner', unlink: 'Unlink', none: 'No partner linked.', open: 'Open file',
    copyTravel: 'Copy flights, hotel and transfers to the partner', copied: 'Copied: {{flights}} flight(s), {{accommodation}} stay(s), {{transfers}} transfer(s)',
  },
  quote: {
    title: 'Quotes & invoices', newQuote: 'New quote', newInvoice: 'New invoice', number: 'Number', kind: 'Type', total: 'Total',
    items: 'Lines', description: 'Description', quantity: 'Qty', unitPrice: 'Unit price', addLine: 'Add line', discount: 'Discount',
    subtotal: 'Subtotal', issueDate: 'Date', dueDate: 'Due date', toInvoice: 'Convert to invoice', language: 'Document language',
    none: 'No quotes or invoices.', note: 'Administrative documents: have your accountant confirm the legal format (VAT/KDV, mandatory details).',
  },
  calendar: {
    title: 'Calendar sync',
    help: 'Add this link in Google Calendar (“From URL”), Apple Calendar or Outlook. Events only show the client reference, never the name.',
    create: 'Create my link', rotate: 'Generate a new link', revoke: 'Turn off', copy: 'Copy link', active: 'Link active',
    shownOnce: 'Copy this link now — it won’t be shown again.',
  },
  mfa: {
    title: 'Two-factor authentication (2FA)', enabled: 'On', disabled: 'Off', setup: 'Turn on 2FA',
    scan: 'Scan this QR code with Google Authenticator, Microsoft Authenticator or Authy, then enter the 6-digit code.',
    code: '6-digit code', enable: 'Confirm', disable: 'Turn off 2FA', recovery: 'Recovery codes',
    recoveryHelp: 'Keep these codes somewhere safe. Each one allows a single sign-in if you lose your phone.',
    loginCode: 'Verification code', loginHelp: 'Enter the code from your authenticator app, or a recovery code.',
    verify: 'Verify', required: 'Your administrator requires two-factor authentication. Turn it on to continue.',
    requireAll: 'Require 2FA for all users', requireHelp: 'Turn on 2FA for your own account first.',
    reset: 'Reset 2FA', secretManual: 'Key for manual entry', security: 'Security',
  },
  leads: {
    title: 'Enquiry sources (last 12 months)', source: 'Source', total: 'Enquiries', converted: 'Converted', rate: 'Conversion rate', cancelled: 'Cancelled',
  },
  integrations: {
    title: 'Integrations & reminders', email: 'E-mail (SMTP)', whatsapp: 'WhatsApp Business API', whatsappInbound: 'Incoming WhatsApp messages',
    webhook: 'Website form (webhook)', scheduler: 'Automatic reminders', on: 'Configured', off: 'Not configured',
    envHelp: 'These connections are set in the server’s .env file (see the README).', webhookUrl: 'Address to give the form',
    testEmail: 'Send a test e-mail', testSent: 'Test e-mail sent to {{to}}', runNow: 'Run reminders now', ran: 'Reminders run',
    reminders: 'Reminders', digestHour: 'Daily summary time (e-mail)', flightHours: 'Flight reminder (hours before departure)',
    templateKey: 'Reminder message template', waTemplate: 'Approved WhatsApp template (optional)',
    waTemplateHelp: 'Needed to message a client who hasn’t written in 24 h. Parameters: {{1}} first name, {{2}} flight, {{3}} departure date.',
    log: 'Delivery log', channel: 'Channel', recipient: 'Recipient',
  },
  consent: {
    field: 'Agrees to automatic reminders (WhatsApp / e-mail)',
    hint: 'Without consent, the flight reminder is added to tasks to be sent by hand.',
  },
  waApi: { send: 'Send via WhatsApp Business', sent: 'Message sent', inbound: 'Received' },
  auth: { showPassword: 'Show password', hidePassword: 'Hide password' },
  gdpr: {
    title: 'GDPR & retention', export: 'Export data (GDPR)', anonymise: 'Anonymise', anonymiseTitle: 'Anonymise this client',
    anonymiseWarn: 'Irreversible: name, contact details, documents, notes and messages are deleted; only anonymous statistics remain. Check retention obligations first (invoices, medical records).',
    typeRef: 'Type the reference {{ref}} to confirm', retention: 'Retention period (years)',
    candidates: 'Files past the retention period', anonymised: 'Anonymised', none: 'Nothing to review.',
  },
  errors: {
    mfa_expired: 'Time ran out. Please sign in again.', invalid_mfa_code: 'Incorrect code.', mfa_setup_required: 'Turn on two-factor authentication to continue.',
    enable_mfa_first: 'Turn on 2FA for your own account first.', email_not_configured: 'E-mail sending is not configured.', email_send_failed: 'The e-mail could not be sent: check SMTP_URL (server, user name, password).', mfa_already_enabled: 'Two-factor authentication is already on.', mfa_setup_not_started: 'Start the two-factor setup first.', mfa_not_enabled: 'Two-factor authentication is not on.', invalid_reference: 'A linked item no longer exists (doctor, room or client). Reload the page.', payload_too_large: 'The data sent is too large.', too_big: 'Too long or too large.', invalid_enum_value: 'Choose a value from the list.',
    whatsapp_not_configured: 'WhatsApp Business is not configured.', whatsapp_window_closed: 'The client hasn’t written in 24 h: WhatsApp only allows an approved template.',
    whatsapp_send_failed: 'WhatsApp sending failed.', no_phone: 'No phone number.', cannot_link_self: 'A client cannot be their own partner.',
    no_partner: 'No partner linked.', no_pathway: 'Choose a treatment pathway first.', reference_mismatch: 'The reference does not match.',
    already_anonymised: 'This client is already anonymised.', client_anonymised: 'This file is anonymised and can no longer be changed.',
  },
};

const ar: Extra = {
  enums: {
    lang: { tr: 'التركية' },
    quoteKind: { QUOTE: 'عرض سعر', INVOICE: 'فاتورة' },
    quoteStatus: { DRAFT: 'مسودة', SENT: 'مرسل', ACCEPTED: 'مقبول', PAID: 'مدفوع', CANCELLED: 'ملغى' },
  },
  driver: {
    title: 'ورقة السائق', help: 'عمليات النقل لليوم والوصول بدون نقل مسجل، جاهزة للإرسال إلى السائقين.',
    download: 'تنزيل PDF', copy: 'نسخ لواتساب', copied: 'تم النسخ', missing: 'وصول بدون نقل مسجل',
    none: 'لا توجد عمليات نقل في هذا اليوم.', pax: 'أشخاص',
  },
  checklist: {
    apply: 'تطبيق قائمة مهام المسار', applied: 'تمت إضافة {{count}} مهمة', title: 'قوائم المهام حسب المسار',
    help: 'مهام تُنشأ تلقائياً عند اختيار مسار للعميل. يُحسب الاستحقاق بالأيام قبل الموعد الأول.',
    item: 'المهمة', daysBefore: 'أيام قبل', addItem: 'إضافة مهمة', key: 'المفتاح',
  },
  partner: {
    title: 'الشريك', link: 'ربط شريك', unlink: 'إلغاء الربط', none: 'لا يوجد شريك مرتبط.', open: 'فتح الملف',
    copyTravel: 'نسخ الرحلات والفندق والنقل إلى الشريك', copied: 'تم النسخ: {{flights}} رحلة، {{accommodation}} إقامة، {{transfers}} نقل',
  },
  quote: {
    title: 'عروض الأسعار والفواتير', newQuote: 'عرض سعر جديد', newInvoice: 'فاتورة جديدة', number: 'الرقم', kind: 'النوع', total: 'الإجمالي',
    items: 'البنود', description: 'الوصف', quantity: 'الكمية', unitPrice: 'سعر الوحدة', addLine: 'إضافة بند', discount: 'الخصم',
    subtotal: 'المجموع الفرعي', issueDate: 'التاريخ', dueDate: 'تاريخ الاستحقاق', toInvoice: 'تحويل إلى فاتورة', language: 'لغة المستند',
    none: 'لا توجد عروض أسعار أو فواتير.', note: 'مستندات إدارية: اطلبوا من محاسبكم التحقق من الصيغة القانونية (الضريبة، البيانات الإلزامية).',
  },
  calendar: {
    title: 'مزامنة التقويم',
    help: 'أضف هذا الرابط في تقويم Google («من عنوان URL») أو تقويم Apple أو Outlook. تعرض الأحداث مرجع العميل فقط، وليس اسمه.',
    create: 'إنشاء رابطي', rotate: 'إنشاء رابط جديد', revoke: 'إيقاف', copy: 'نسخ الرابط', active: 'الرابط نشط',
    shownOnce: 'انسخ هذا الرابط الآن — لن يُعرض مرة أخرى.',
  },
  mfa: {
    title: 'المصادقة الثنائية (2FA)', enabled: 'مفعّلة', disabled: 'غير مفعّلة', setup: 'تفعيل المصادقة الثنائية',
    scan: 'امسح رمز QR هذا باستخدام Google Authenticator أو Microsoft Authenticator أو Authy، ثم أدخل الرمز المكون من 6 أرقام.',
    code: 'رمز من 6 أرقام', enable: 'تأكيد', disable: 'إيقاف المصادقة الثنائية', recovery: 'رموز الاسترداد',
    recoveryHelp: 'احفظ هذه الرموز في مكان آمن. يتيح كل رمز تسجيل دخول واحداً إذا فقدت هاتفك.',
    loginCode: 'رمز التحقق', loginHelp: 'أدخل الرمز من تطبيق المصادقة، أو رمز استرداد.',
    verify: 'تحقق', required: 'يشترط المسؤول المصادقة الثنائية. فعّلها للمتابعة.',
    requireAll: 'فرض المصادقة الثنائية على جميع المستخدمين', requireHelp: 'فعّل المصادقة الثنائية لحسابك أولاً.',
    reset: 'إعادة تعيين المصادقة الثنائية', secretManual: 'مفتاح للإدخال اليدوي', security: 'الأمان',
  },
  leads: {
    title: 'مصادر الاستفسارات (آخر 12 شهراً)', source: 'المصدر', total: 'الاستفسارات', converted: 'تحولت إلى مرضى', rate: 'معدل التحويل', cancelled: 'ملغاة',
  },
  integrations: {
    title: 'التكاملات والتذكيرات', email: 'البريد الإلكتروني (SMTP)', whatsapp: 'واجهة واتساب للأعمال', whatsappInbound: 'استقبال رسائل واتساب',
    webhook: 'نموذج الموقع (webhook)', scheduler: 'التذكيرات التلقائية', on: 'مُعدّ', off: 'غير مُعدّ',
    envHelp: 'تُضبط هذه الاتصالات في ملف ‎.env على الخادم (راجع README).', webhookUrl: 'العنوان الذي يُعطى للنموذج',
    testEmail: 'إرسال بريد تجريبي', testSent: 'تم إرسال بريد تجريبي إلى {{to}}', runNow: 'تشغيل التذكيرات الآن', ran: 'تم تشغيل التذكيرات',
    reminders: 'التذكيرات', digestHour: 'وقت الملخص اليومي (بريد)', flightHours: 'تذكير الرحلة (ساعات قبل المغادرة)',
    templateKey: 'نموذج رسالة التذكير', waTemplate: 'نموذج واتساب معتمد (اختياري)',
    waTemplateHelp: 'مطلوب لمراسلة عميل لم يكتب منذ 24 ساعة. المعاملات: {{1}} الاسم، {{2}} الرحلة، {{3}} تاريخ المغادرة.',
    log: 'سجل الإرسال', channel: 'القناة', recipient: 'المستلم',
  },
  consent: {
    field: 'يوافق على التذكيرات التلقائية (واتساب / بريد)',
    hint: 'بدون موافقة، يُضاف تذكير الرحلة إلى المهام لإرساله يدوياً.',
  },
  waApi: { send: 'إرسال عبر واتساب للأعمال', sent: 'تم إرسال الرسالة', inbound: 'وارد' },
  auth: { showPassword: 'إظهار كلمة المرور', hidePassword: 'إخفاء كلمة المرور' },
  gdpr: {
    title: 'حماية البيانات والاحتفاظ', export: 'تصدير البيانات', anonymise: 'إخفاء الهوية', anonymiseTitle: 'إخفاء هوية هذا العميل',
    anonymiseWarn: 'إجراء لا رجعة فيه: يُحذف الاسم وبيانات الاتصال والمستندات والملاحظات والرسائل؛ تبقى إحصائيات مجهولة فقط. تحقق أولاً من التزامات الاحتفاظ (الفواتير، الملف الطبي).',
    typeRef: 'اكتب المرجع {{ref}} للتأكيد', retention: 'مدة الاحتفاظ (سنوات)',
    candidates: 'ملفات تجاوزت مدة الاحتفاظ', anonymised: 'مجهول الهوية', none: 'لا شيء للمراجعة.',
  },
  errors: {
    mfa_expired: 'انتهت المهلة. يرجى تسجيل الدخول مجدداً.', invalid_mfa_code: 'رمز غير صحيح.', mfa_setup_required: 'فعّل المصادقة الثنائية للمتابعة.',
    enable_mfa_first: 'فعّل المصادقة الثنائية لحسابك أولاً.', email_not_configured: 'إرسال البريد غير مُعدّ.', email_send_failed: 'تعذّر إرسال البريد: تحقّق من SMTP_URL (الخادم واسم المستخدم وكلمة المرور).', mfa_already_enabled: 'المصادقة الثنائية مفعّلة بالفعل.', mfa_setup_not_started: 'ابدأ إعداد المصادقة الثنائية أولاً.', mfa_not_enabled: 'المصادقة الثنائية غير مفعّلة.', invalid_reference: 'عنصر مرتبط لم يعد موجوداً (طبيب أو غرفة أو عميل). أعد تحميل الصفحة.', payload_too_large: 'البيانات المرسلة كبيرة جداً.', too_big: 'القيمة طويلة أو كبيرة جداً.', invalid_enum_value: 'اختر قيمة من القائمة.',
    whatsapp_not_configured: 'واتساب للأعمال غير مُعدّ.', whatsapp_window_closed: 'لم يكتب العميل منذ 24 ساعة: يسمح واتساب بنموذج معتمد فقط.',
    whatsapp_send_failed: 'فشل الإرسال عبر واتساب.', no_phone: 'لا يوجد رقم هاتف.', cannot_link_self: 'لا يمكن ربط العميل بنفسه.',
    no_partner: 'لا يوجد شريك مرتبط.', no_pathway: 'اختر مسار العلاج أولاً.', reference_mismatch: 'المرجع غير مطابق.',
    already_anonymised: 'هذا العميل مجهول الهوية بالفعل.', client_anonymised: 'هذا الملف مجهول الهوية ولا يمكن تعديله.',
  },
};

const tr: Extra = {
  enums: {
    lang: { tr: 'Türkçe' },
    quoteKind: { QUOTE: 'Fiyat teklifi', INVOICE: 'Fatura' },
    quoteStatus: { DRAFT: 'Taslak', SENT: 'Gönderildi', ACCEPTED: 'Kabul edildi', PAID: 'Ödendi', CANCELLED: 'İptal edildi' },
  },
  driver: {
    title: 'Sürücü listesi', help: 'Günün transferleri ve transferi kaydedilmemiş varışlar; sürücülere gönderilmeye hazır.',
    download: 'PDF indir', copy: 'WhatsApp için kopyala', copied: 'Kopyalandı', missing: 'Transferi kaydedilmemiş varışlar',
    none: 'Bu gün transfer yok.', pax: 'kişi',
  },
  checklist: {
    apply: 'Tedavi yolu kontrol listesini uygula', applied: '{{count}} görev eklendi', title: 'Tedavi yoluna göre kontrol listeleri',
    help: 'Bir hasta için tedavi yolu seçildiğinde otomatik oluşturulan görevler. Son tarih, ilk randevudan önceki gün sayısıyla hesaplanır.',
    item: 'Görev', daysBefore: 'Gün önce', addItem: 'Görev ekle', key: 'Anahtar',
  },
  partner: {
    title: 'Eş / partner', link: 'Partner bağla', unlink: 'Bağlantıyı kaldır', none: 'Bağlı partner yok.', open: 'Dosyayı aç',
    copyTravel: 'Uçuşları, oteli ve transferleri partnere kopyala', copied: 'Kopyalandı: {{flights}} uçuş, {{accommodation}} konaklama, {{transfers}} transfer',
  },
  quote: {
    title: 'Teklifler ve faturalar', newQuote: 'Yeni teklif', newInvoice: 'Yeni fatura', number: 'Numara', kind: 'Tür', total: 'Toplam',
    items: 'Kalemler', description: 'Açıklama', quantity: 'Adet', unitPrice: 'Birim fiyat', addLine: 'Kalem ekle', discount: 'İndirim',
    subtotal: 'Ara toplam', issueDate: 'Tarih', dueDate: 'Son ödeme tarihi', toInvoice: 'Faturaya dönüştür', language: 'Belge dili',
    none: 'Teklif veya fatura yok.', note: 'İdari belgeler: yasal biçimi (KDV, zorunlu bilgiler) muhasebecinize onaylatın.',
  },
  calendar: {
    title: 'Takvim senkronizasyonu',
    help: 'Bu bağlantıyı Google Takvim’e (“URL’den”), Apple Takvim’e veya Outlook’a ekleyin. Etkinliklerde yalnızca hasta referansı görünür, ad asla görünmez.',
    create: 'Bağlantımı oluştur', rotate: 'Yeni bağlantı oluştur', revoke: 'Kapat', copy: 'Bağlantıyı kopyala', active: 'Bağlantı aktif',
    shownOnce: 'Bu bağlantıyı şimdi kopyalayın — tekrar gösterilmeyecek.',
  },
  mfa: {
    title: 'İki adımlı doğrulama (2FA)', enabled: 'Açık', disabled: 'Kapalı', setup: '2FA’yı aç',
    scan: 'Bu QR kodunu Google Authenticator, Microsoft Authenticator veya Authy ile tarayın, ardından 6 haneli kodu girin.',
    code: '6 haneli kod', enable: 'Onayla', disable: '2FA’yı kapat', recovery: 'Kurtarma kodları',
    recoveryHelp: 'Bu kodları güvenli bir yerde saklayın. Telefonunuzu kaybederseniz her biri tek bir girişe izin verir.',
    loginCode: 'Doğrulama kodu', loginHelp: 'Doğrulama uygulamanızdaki kodu veya bir kurtarma kodunu girin.',
    verify: 'Doğrula', required: 'Yöneticiniz iki adımlı doğrulamayı zorunlu kıldı. Devam etmek için açın.',
    requireAll: 'Tüm kullanıcılar için 2FA zorunlu olsun', requireHelp: 'Önce kendi hesabınız için 2FA’yı açın.',
    reset: '2FA’yı sıfırla', secretManual: 'Elle giriş anahtarı', security: 'Güvenlik',
  },
  leads: {
    title: 'Talep kaynakları (son 12 ay)', source: 'Kaynak', total: 'Talepler', converted: 'Hastaya dönüşen', rate: 'Dönüşüm oranı', cancelled: 'İptal',
  },
  integrations: {
    title: 'Entegrasyonlar ve hatırlatmalar', email: 'E-posta (SMTP)', whatsapp: 'WhatsApp Business API', whatsappInbound: 'Gelen WhatsApp mesajları',
    webhook: 'Web sitesi formu (webhook)', scheduler: 'Otomatik hatırlatmalar', on: 'Yapılandırıldı', off: 'Yapılandırılmadı',
    envHelp: 'Bu bağlantılar sunucudaki .env dosyasında ayarlanır (README’ye bakın).', webhookUrl: 'Forma verilecek adres',
    testEmail: 'Test e-postası gönder', testSent: 'Test e-postası {{to}} adresine gönderildi', runNow: 'Hatırlatmaları şimdi çalıştır', ran: 'Hatırlatmalar çalıştırıldı',
    reminders: 'Hatırlatmalar', digestHour: 'Günlük özet saati (e-posta)', flightHours: 'Uçuş hatırlatması (kalkıştan kaç saat önce)',
    templateKey: 'Hatırlatma mesaj şablonu', waTemplate: 'Onaylı WhatsApp şablonu (isteğe bağlı)',
    waTemplateHelp: '24 saattir yazmamış bir hastaya mesaj göndermek için gerekir. Parametreler: {{1}} ad, {{2}} uçuş, {{3}} kalkış tarihi.',
    log: 'Gönderim geçmişi', channel: 'Kanal', recipient: 'Alıcı',
  },
  consent: {
    field: 'Otomatik hatırlatmaları kabul ediyor (WhatsApp / e-posta)',
    hint: 'Onay yoksa uçuş hatırlatması elle gönderilmek üzere görevlere eklenir.',
  },
  waApi: { send: 'WhatsApp Business ile gönder', sent: 'Mesaj gönderildi', inbound: 'Gelen' },
  auth: { showPassword: 'Parolayı göster', hidePassword: 'Parolayı gizle' },
  gdpr: {
    title: 'KVKK / GDPR ve saklama', export: 'Verileri dışa aktar', anonymise: 'Anonimleştir', anonymiseTitle: 'Bu hastayı anonimleştir',
    anonymiseWarn: 'Geri alınamaz: ad, iletişim bilgileri, belgeler, notlar ve mesajlar silinir; yalnızca anonim istatistikler kalır. Önce saklama yükümlülüklerini (faturalar, tıbbi kayıt) kontrol edin.',
    typeRef: 'Onaylamak için {{ref}} referansını yazın', retention: 'Saklama süresi (yıl)',
    candidates: 'Saklama süresini aşan dosyalar', anonymised: 'Anonimleştirildi', none: 'İncelenecek dosya yok.',
  },
  errors: {
    mfa_expired: 'Süre doldu. Lütfen tekrar giriş yapın.', invalid_mfa_code: 'Kod hatalı.', mfa_setup_required: 'Devam etmek için iki adımlı doğrulamayı açın.',
    enable_mfa_first: 'Önce kendi hesabınız için 2FA’yı açın.', email_not_configured: 'E-posta gönderimi yapılandırılmadı.', email_send_failed: 'E-posta gönderilemedi: SMTP_URL ayarını kontrol edin (sunucu, kullanıcı adı, parola).', mfa_already_enabled: 'İki adımlı doğrulama zaten açık.', mfa_setup_not_started: 'Önce iki adımlı doğrulama kurulumunu başlatın.', mfa_not_enabled: 'İki adımlı doğrulama açık değil.', invalid_reference: 'Bağlı bir öğe artık yok (doktor, oda veya hasta). Sayfayı yenileyin.', payload_too_large: 'Gönderilen veri çok büyük.', too_big: 'Değer çok uzun veya çok büyük.', invalid_enum_value: 'Listeden bir değer seçin.',
    whatsapp_not_configured: 'WhatsApp Business yapılandırılmadı.', whatsapp_window_closed: 'Hasta 24 saattir yazmadı: WhatsApp yalnızca onaylı şablona izin verir.',
    whatsapp_send_failed: 'WhatsApp gönderimi başarısız.', no_phone: 'Telefon numarası yok.', cannot_link_self: 'Bir hasta kendi partneri olamaz.',
    no_partner: 'Bağlı partner yok.', no_pathway: 'Önce bir tedavi yolu seçin.', reference_mismatch: 'Referans eşleşmiyor.',
    already_anonymised: 'Bu hasta zaten anonimleştirildi.', client_anonymised: 'Bu dosya anonimleştirildi ve artık değiştirilemez.',
  },
};

export const EXTRA = { fr, en, ar, tr };
