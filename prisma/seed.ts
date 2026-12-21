/**
 * Reference data only: roles, permissions, countries, treatment categories,
 * message templates and default settings. Safe to run repeatedly (idempotent).
 * No client data and no user accounts are created here — use `npm run setup:admin`.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import 'dotenv/config';
import { PrismaClient } from '../apps/backend/src/generated/prisma/client.ts';
import {
  buildCountryList, DEFAULT_READINESS_CONFIG, PERMISSIONS, ROLE_KEYS, ROLE_PERMISSIONS,
} from '../packages/shared/src/index.ts';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const ROLE_NAMES: Record<string, string> = {
  admin: 'Administrator',
  coordinator: 'Client coordinator',
  viewer: 'Read-only',
  clinical: 'Clinical staff',
};

// Common fertility-clinic services. Admins can deactivate or add categories in Settings.
// [code, French, English, Arabic]
const TREATMENTS = [
  ['CONSULTATION', 'Consultation de fertilité', 'Fertility consultation', 'استشارة الخصوبة'],
  ['INITIAL_TESTS', 'Bilan de fertilité initial', 'Initial fertility tests', 'فحوصات الخصوبة الأولية'],
  ['IVF', 'Fécondation in vitro (FIV)', 'In vitro fertilisation (IVF)', 'أطفال الأنابيب (IVF)'],
  ['ICSI', 'ICSI', 'ICSI', 'الحقن المجهري (ICSI)'],
  ['EGG_DONATION', 'Don d’ovocytes', 'Egg donation', 'التبرع بالبويضات'],
  ['SPERM_DONATION', 'Don de sperme', 'Sperm donation', 'التبرع بالحيوانات المنوية'],
  ['EMBRYO_DONATION', 'Don d’embryons', 'Embryo donation', 'التبرع بالأجنة'],
  ['EMBRYO_TRANSFER', 'Transfert d’embryon', 'Embryo transfer', 'نقل الأجنة'],
  ['FET', 'Transfert d’embryon congelé (TEC)', 'Frozen embryo transfer (FET)', 'نقل الأجنة المجمدة'],
  ['GENDER_SELECTION', 'Sélection du sexe', 'Gender selection', 'اختيار جنس الجنين'],
  ['IVF_CYTOPLASMIC', 'FIV + transfert cytoplasmique', 'IVF + cytoplasmic transfer', 'أطفال الأنابيب مع نقل السيتوبلازم'],
  ['CYTOPLASMIC_TRANSFER', 'Transfert cytoplasmique', 'Cytoplasmic transfer', 'نقل السيتوبلازم'],
  ['TANDEM_IVF', 'Cycle FIV tandem', 'Tandem IVF cycle', 'دورة أطفال أنابيب مزدوجة (Tandem)'],
  ['SURROGACY_IVF', 'FIV avec gestation pour autrui', 'Surrogacy IVF', 'أطفال الأنابيب مع الأم البديلة'],
  ['IVF_PHYSIOTHERAPY', 'FIV et physiothérapie', 'IVF and physiotherapy', 'أطفال الأنابيب والعلاج الطبيعي'],
  ['EGG_FREEZING', 'Congélation d’ovocytes', 'Egg freezing', 'تجميد البويضات'],
  ['SPERM_FREEZING', 'Congélation de sperme', 'Sperm freezing', 'تجميد الحيوانات المنوية'],
  ['EMBRYO_FREEZING', 'Congélation d’embryons', 'Embryo freezing', 'تجميد الأجنة'],
  ['PGD', 'Diagnostic préimplantatoire (DPI)', 'Pre-implantation genetic diagnosis (PGD)', 'التشخيص الوراثي قبل الزرع (PGD)'],
  ['NGS', 'Séquençage nouvelle génération (NGS)', 'Next-generation sequencing (NGS)', 'تسلسل الجيل التالي (NGS)'],
  ['GENETICS', 'Génétique', 'Genetics', 'الوراثة'],
  ['LAPAROSCOPY_HYSTEROSCOPY', 'Laparoscopie et hystéroscopie', 'Laparoscopy and hysteroscopy', 'تنظير البطن وتنظير الرحم'],
  ['SPERM_RETRIEVAL', 'Prélèvement de spermatozoïdes', 'Sperm retrieval', 'استخراج الحيوانات المنوية'],
  ['PREGNANCY_MONITORING', 'Suivi de grossesse', 'Pregnancy monitoring', 'متابعة الحمل'],
  ['CERVICAL_CERCLAGE', 'Cerclage du col', 'Cervical cerclage (cervical stitch)', 'ربط عنق الرحم'],
  ['DELIVERY', 'Accouchement', 'Delivery', 'الولادة'],
  ['ASSESSMENT', 'Évaluation de fertilité', 'Fertility assessment', 'تقييم الخصوبة'],
  ['OTHER', 'Autre', 'Other', 'أخرى'],
] as const;

type Tpl = { key: string; name: Record<string, string>; subject: Record<string, string>; body: Record<string, string> };
const TEMPLATES: Tpl[] = [
  {
    key: 'flight_reminder',
    name: { fr: 'Rappel de vol (automatique)', en: 'Flight reminder (automatic)', ar: 'تذكير بالرحلة (تلقائي)', tr: 'Uçuş hatırlatması (otomatik)' },
    subject: { fr: 'Votre voyage approche', en: 'Your trip is coming up', ar: 'موعد سفركم يقترب', tr: 'Seyahatiniz yaklaşıyor' },
    body: {
      fr: 'Bonjour {{firstName}},\n\nPetit rappel : votre vol {{flightNumber}} part le {{departureDate}} et arrive le {{arrivalDate}} ({{arrivalAirport}}). Notre chauffeur vous attendra à l’arrivée.\nN’oubliez pas votre passeport.\n\nÀ très bientôt,\n{{clinicName}} — WhatsApp {{clinicPhone}}',
      en: 'Hello {{firstName}},\n\nA quick reminder: your flight {{flightNumber}} departs on {{departureDate}} and arrives on {{arrivalDate}} ({{arrivalAirport}}). Our driver will meet you on arrival.\nPlease remember your passport.\n\nSee you soon,\n{{clinicName}} — WhatsApp {{clinicPhone}}',
      ar: 'مرحباً {{firstName}}،\n\nتذكير: رحلتكم {{flightNumber}} تغادر بتاريخ {{departureDate}} وتصل بتاريخ {{arrivalDate}} ({{arrivalAirport}}). سيكون سائقنا في استقبالكم عند الوصول.\nلا تنسوا جواز السفر.\n\nإلى اللقاء قريباً،\n{{clinicName}} — واتساب {{clinicPhone}}',
      tr: 'Merhaba {{firstName}},\n\nKüçük bir hatırlatma: {{flightNumber}} sefer sayılı uçuşunuz {{departureDate}} tarihinde kalkıyor ve {{arrivalDate}} tarihinde ({{arrivalAirport}}) varıyor. Şoförümüz sizi varışta karşılayacaktır.\nLütfen pasaportunuzu unutmayın.\n\nYakında görüşmek üzere,\n{{clinicName}} — WhatsApp {{clinicPhone}}',
    },
  },
  {
    key: 'welcome',
    name: { fr: 'Bienvenue', en: 'Welcome', ar: 'ترحيب', tr: 'Hoş geldiniz' },
    subject: { fr: 'Votre dossier {{reference}}', en: 'Your file {{reference}}', ar: 'ملفك {{reference}}', tr: 'Dosyanız {{reference}}' },
    body: {
      fr: 'Bonjour {{firstName}},\n\nMerci pour votre confiance. Votre dossier a été créé sous la référence {{reference}}. Je suis votre coordinatrice et je vous accompagnerai pour l’organisation de votre séjour à Chypre.\n\nBien cordialement,\n{{clinicName}}',
      en: 'Hello {{firstName}},\n\nThank you for contacting us. Your file has been created with reference {{reference}}. I am your coordinator and will help you organise your stay in Cyprus.\n\nKind regards,\n{{clinicName}}',
      ar: 'مرحباً {{firstName}}،\n\nشكراً لثقتكم. تم إنشاء ملفكم برقم المرجع {{reference}}. أنا منسقتكم وسأرافقكم في تنظيم إقامتكم في قبرص.\n\nمع أطيب التحيات،\n{{clinicName}}',
      tr: 'Merhaba {{firstName}},\n\nBizi tercih ettiğiniz için teşekkür ederiz. Dosyanız {{reference}} referans numarasıyla oluşturuldu. Hasta koordinatörünüz olarak Kıbrıs’taki konaklamanızın planlanmasında size yardımcı olacağım.\n\nSaygılarımla,\n{{clinicName}}',
    },
  },
  {
    key: 'appointment_confirmation',
    name: { fr: 'Confirmation de rendez-vous', en: 'Appointment confirmation', ar: 'تأكيد الموعد', tr: 'Randevu onayı' },
    subject: { fr: 'Confirmation de votre rendez-vous', en: 'Your appointment confirmation', ar: 'تأكيد موعدكم', tr: 'Randevunuzun onayı' },
    body: {
      fr: 'Bonjour {{firstName}},\n\nVotre rendez-vous est confirmé le {{appointmentDate}} ({{appointmentLocation}}).\nMerci de nous contacter pour toute question.\n\n{{clinicName}}',
      en: 'Hello {{firstName}},\n\nYour appointment is confirmed for {{appointmentDate}} ({{appointmentLocation}}).\nPlease contact us with any questions.\n\n{{clinicName}}',
      ar: 'مرحباً {{firstName}}،\n\nتم تأكيد موعدكم بتاريخ {{appointmentDate}} ({{appointmentLocation}}).\nيرجى التواصل معنا لأي استفسار.\n\n{{clinicName}}',
      tr: 'Merhaba {{firstName}},\n\nRandevunuz {{appointmentDate}} tarihinde ({{appointmentLocation}}) onaylanmıştır.\nHerhangi bir sorunuz için bize ulaşabilirsiniz.\n\n{{clinicName}}',
    },
  },
  {
    key: 'travel_details',
    name: { fr: 'Détails du voyage', en: 'Travel details', ar: 'تفاصيل السفر', tr: 'Seyahat bilgileri' },
    subject: { fr: 'Votre voyage à Chypre', en: 'Your trip to Cyprus', ar: 'رحلتكم إلى قبرص', tr: 'Kıbrıs seyahatiniz' },
    body: {
      fr: 'Bonjour {{firstName}},\n\nVoici le récapitulatif de votre voyage :\n- Vol : {{flightNumber}}, arrivée le {{arrivalDate}}\n- Hébergement : {{hotelName}} du {{checkIn}} au {{checkOut}}\n\nUn chauffeur vous attendra à l’aéroport.\n\n{{clinicName}}',
      en: 'Hello {{firstName}},\n\nHere is a summary of your trip:\n- Flight: {{flightNumber}}, arriving {{arrivalDate}}\n- Accommodation: {{hotelName}} from {{checkIn}} to {{checkOut}}\n\nA driver will meet you at the airport.\n\n{{clinicName}}',
      ar: 'مرحباً {{firstName}}،\n\nإليكم ملخص رحلتكم:\n- الرحلة: {{flightNumber}}، الوصول {{arrivalDate}}\n- الإقامة: {{hotelName}} من {{checkIn}} إلى {{checkOut}}\n\nسيكون السائق في انتظاركم في المطار.\n\n{{clinicName}}',
      tr: 'Merhaba {{firstName}},\n\nSeyahat özetiniz:\n- Uçuş: {{flightNumber}}, varış {{arrivalDate}}\n- Konaklama: {{hotelName}}, {{checkIn}} – {{checkOut}}\n\nŞoförümüz sizi havalimanında karşılayacaktır.\n\n{{clinicName}}',
    },
  },
  {
    key: 'airport_welcome',
    name: { fr: 'Accueil à l’aéroport', en: 'Airport welcome', ar: 'الاستقبال في المطار', tr: 'Havalimanında karşılama' },
    subject: { fr: 'Votre arrivée à Chypre', en: 'Your arrival in Cyprus', ar: 'وصولكم إلى قبرص', tr: 'Kıbrıs’a varışınız' },
    body: {
      fr: 'Bonjour {{firstName}},\n\nVotre vol {{flightNumber}} arrive le {{arrivalDate}}. Notre chauffeur vous attendra à la sortie de l’aéroport avec une pancarte à votre nom et vous conduira à {{hotelName}}.\nSi vous arrivez par Larnaca, gardez votre passeport à portée de main pour le passage du point de contrôle vers le Nord.\n\nPour toute question : WhatsApp {{clinicPhone}}\n{{clinicName}}',
      en: 'Hello {{firstName}},\n\nYour flight {{flightNumber}} arrives on {{arrivalDate}}. Our driver will meet you at the airport exit with a sign showing your name and take you to {{hotelName}}.\nIf you arrive via Larnaca, keep your passport at hand for the checkpoint crossing to the North.\n\nAny questions: WhatsApp {{clinicPhone}}\n{{clinicName}}',
      ar: 'مرحباً {{firstName}}،\n\nتصل رحلتكم {{flightNumber}} بتاريخ {{arrivalDate}}. سيكون سائقنا في انتظاركم عند مخرج المطار بلافتة تحمل اسمكم ليوصلكم إلى {{hotelName}}.\nإذا كان وصولكم عبر لارنكا، يرجى إبقاء جواز السفر في متناول اليد لعبور نقطة التفتيش إلى الشمال.\n\nلأي استفسار: واتساب {{clinicPhone}}\n{{clinicName}}',
      tr: 'Merhaba {{firstName}},\n\n{{flightNumber}} sefer sayılı uçuşunuz {{arrivalDate}} tarihinde varıyor. Şoförümüz adınızın yazılı olduğu bir tabelayla sizi havalimanı çıkışında karşılayıp {{hotelName}} adresine götürecektir.\nLarnaka üzerinden geliyorsanız, Kuzey’e geçişte kontrol noktası için pasaportunuzu yanınızda bulundurun.\n\nSorularınız için: WhatsApp {{clinicPhone}}\n{{clinicName}}',
    },
  },
  {
    key: 'documents_request',
    name: { fr: 'Demande de documents', en: 'Document request', ar: 'طلب مستندات', tr: 'Belge talebi' },
    subject: { fr: 'Documents nécessaires', en: 'Documents required', ar: 'المستندات المطلوبة', tr: 'Gerekli belgeler' },
    body: {
      fr: 'Bonjour {{firstName}},\n\nAfin de finaliser l’organisation de votre séjour, merci de nous envoyer une copie de votre passeport ainsi que votre billet d’avion.\n\n{{clinicName}}',
      en: 'Hello {{firstName}},\n\nTo finalise your travel arrangements, please send us a copy of your passport and your flight ticket.\n\n{{clinicName}}',
      ar: 'مرحباً {{firstName}}،\n\nلاستكمال ترتيبات سفركم، يرجى إرسال نسخة من جواز السفر وتذكرة الطيران.\n\n{{clinicName}}',
      tr: 'Merhaba {{firstName}},\n\nSeyahat planınızı tamamlayabilmemiz için lütfen pasaportunuzun ve uçak biletinizin bir kopyasını gönderin.\n\n{{clinicName}}',
    },
  },
  {
    key: 'follow_up',
    name: { fr: 'Suivi', en: 'Follow-up', ar: 'متابعة', tr: 'Takip' },
    subject: { fr: 'Prise de nouvelles', en: 'Checking in', ar: 'للاطمئنان عليكم', tr: 'Nasılsınız?' },
    body: {
      fr: 'Bonjour {{firstName}},\n\nNous espérons que vous allez bien depuis votre retour. N’hésitez pas à nous contacter si vous avez besoin de quoi que ce soit.\n\n{{clinicName}}',
      en: 'Hello {{firstName}},\n\nWe hope you are well since returning home. Please do not hesitate to contact us if you need anything.\n\n{{clinicName}}',
      ar: 'مرحباً {{firstName}}،\n\nنأمل أن تكونوا بخير منذ عودتكم. لا تترددوا في التواصل معنا إذا احتجتم إلى أي شيء.\n\n{{clinicName}}',
      tr: 'Merhaba {{firstName}},\n\nDönüşünüzden bu yana iyi olduğunuzu umuyoruz. Herhangi bir ihtiyacınız olursa bize ulaşmaktan çekinmeyin.\n\n{{clinicName}}',
    },
  },
];

async function main() {
  for (const key of PERMISSIONS) await prisma.permission.upsert({ where: { key }, create: { key }, update: {} });
  const perms = await prisma.permission.findMany();
  for (const key of ROLE_KEYS) {
    const role = await prisma.role.upsert({ where: { key }, create: { key, name: ROLE_NAMES[key] }, update: { name: ROLE_NAMES[key] } });
    // Re-sync permissions so code changes to ROLE_PERMISSIONS are applied.
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const wanted = perms.filter((p) => (ROLE_PERMISSIONS[key] as string[]).includes(p.key));
    await prisma.rolePermission.createMany({ data: wanted.map((p) => ({ roleId: role.id, permissionId: p.id })) });
  }

  for (const c of buildCountryList()) {
    await prisma.country.upsert({ where: { iso2: c.iso2 }, create: c, update: c });
  }

  for (const [i, [code, fr, en, ar]] of TREATMENTS.entries()) {
    await prisma.treatmentType.upsert({ where: { code }, create: { code, nameFr: fr, nameEn: en, nameAr: ar, sortOrder: i }, update: {} });
  }

  for (const t of TEMPLATES) {
    for (const language of ['fr', 'en', 'ar', 'tr'] as const) {
      await prisma.messageTemplate.upsert({
        where: { key_language: { key: t.key, language } },
        create: { key: t.key, language, name: t.name[language], subject: t.subject[language], body: t.body[language] },
        update: {},
      });
    }
  }

  await prisma.systemSetting.upsert({ where: { key: 'readiness' }, create: { key: 'readiness', value: DEFAULT_READINESS_CONFIG }, update: {} });
  await prisma.systemSetting.upsert({
    where: { key: 'clinic' },
    create: {
      key: 'clinic',
      value: {
        clinicName: 'Demo IVF Clinic',
        clinicAddress: null,
        clinicPhone: null,
        clinicEmail: null,
        upcomingWindowDays: 14,
      },
    },
    update: {},
  });
  // Starting resources, only on an empty installation (admins manage them afterwards).
  if ((await prisma.clinicLocation.count()) === 0) {
    await prisma.clinicLocation.createMany({
      data: [
        { name: 'Demo IVF Clinic', address: null, isExclusive: false },
        { name: 'Salle de transfert / Transfer room', address: 'Demo IVF Clinic', isExclusive: true },
      ],
    });
  }
  if ((await prisma.doctor.count()) === 0) {
    await prisma.doctor.create({ data: { name: 'Dr. Example' } });
  }
  console.log('✔ Reference data seeded (roles, permissions, %d countries, treatments, templates, settings).', await prisma.country.count());
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
