import { ArrowLeft } from 'lucide-react'
import { useApp } from '../lib/store'
import { site } from '../lib/i18n'

export function LegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const { t, lang, navigate } = useApp()
  const isPrivacy = kind === 'privacy'

  const en = isPrivacy
    ? [
        {
          h: 'What we collect',
          p: 'When you drop off a device we record your name, phone number and the device details so we can repair it and contact you. Nothing more.',
        },
        {
          h: 'What we publish',
          p: 'The public job tracker only ever shows a receipt number, the device type, the milestone list and technician notes. Customer names are shortened to a first name and an initial, and phone numbers are never published.',
        },
        {
          h: 'No customer accounts',
          p: 'You never create an account to track a job or order from the store. Your receipt number is the only key needed, and it is printed on your slip.',
        },
        {
          h: 'Storage and security',
          p: 'Records are stored in an encrypted, access-controlled database. Public visitors have read-only access to a masked view. Staff access is limited to the two business partners and is password protected.',
        },
        {
          h: 'Removal',
          p: 'Ask us on WhatsApp and we will hide your job from the public queue immediately, keeping the workshop record intact.',
        },
      ]
    : [
        {
          h: 'Repair estimates',
          p: 'Quotes are issued after diagnosis and are valid for 14 days. We do not begin chargeable work until you approve the quote on WhatsApp or in store.',
        },
        {
          h: 'Warranty',
          p: 'Replaced parts carry the warranty printed on your invoice or certificate. Warranty does not cover liquid damage, physical impact or third-party tampering after handover.',
        },
        {
          h: 'Uncollected devices',
          p: 'Devices left more than 60 days after the ready-for-pickup update may be sold to recover storage and labour costs, after we attempt contact twice.',
        },
        {
          h: 'Data on your device',
          p: 'Back up anything important before handing a device over. We take care but cannot guarantee data recovery, and we do not image your files without asking.',
        },
        {
          h: 'Store orders',
          p: 'Prices shown on the store are live from our shop POS and can change. An order is confirmed only when we reply on WhatsApp. Availability is not reserved until confirmed.',
        },
      ]

  const si = isPrivacy
    ? [
        { h: 'අප රැස් කරන දේ', p: 'උපාංගයක් භාරදෙන විට අලුත්වැඩියාව සහ සම්බන්ධ කරගැනීම සඳහා ඔබේ නම, දුරකථන අංකය සහ උපාංග විස්තර සටහන් කරගනිමු. ඊට වැඩි කිසිවක් නොවේ.' },
        { h: 'අප ප්‍රකාශ කරන දේ', p: 'පොදු ට්‍රැකර් එකේ පෙන්වන්නේ රිසිට් අංකය, උපාංග වර්ගය, පියවර ලැයිස්තුව සහ තාක්ෂණික සටහන් පමණි. පාරිභෝගික නම් කෙටි කර පෙන්වන අතර දුරකථන අංක කිසිවිටෙක ප්‍රකාශ නොකෙරේ.' },
        { h: 'පාරිභෝගික ගිණුම් නැත', p: 'වැඩක් බැලීමට හෝ වෙළඳසැලෙන් ඇණවුම් කිරීමට ගිණුමක් සෑදිය යුතු නැත. ඔබේ රිසිට් අංකය පමණක් අවශ්‍ය වේ.' },
        { h: 'ගබඩා කිරීම සහ ආරක්ෂාව', p: 'වාර්තා සුරක්ෂිත, ප්‍රවේශය පාලනය කරන ලද දත්ත ගබඩාවක තබා ඇත. පොදු පිවිසුම්කරුවන්ට ඇත්තේ කියවීමට පමණක් වන සැඟවූ දර්ශනයකි. කාර්ය මණ්ඩල ප්‍රවේශය හවුල්කරුවන් දෙදෙනාට පමණක් සීමා වේ.' },
        { h: 'ඉවත් කිරීම', p: 'WhatsApp හරහා ඉල්ලා සිටින්න, අපි ඔබේ වැඩ පොදු පෝලිමෙන් වහාම සඟවමු.' },
      ]
    : [
        { h: 'අලුත්වැඩියා ඇස්තමේන්තු', p: 'මිල ගණන් රෝග විනිශ්චයෙන් පසු නිකුත් වන අතර දින 14ක් වලංගු වේ. ඔබ අනුමත කරන තෙක් ගාස්තු අය කරන වැඩ ආරම්භ නොකෙරේ.' },
        { h: 'වගකීම', p: 'මාරු කළ කොටස් සඳහා ඉන්වොයිසයේ හෝ සහතිකයේ සඳහන් වගකීම බලපායි. දියර හානි, භෞතික බලපෑම් සහ තෙවන පාර්ශවීය වෙනස්කම් ඊට ඇතුළත් නොවේ.' },
        { h: 'නොගෙන යන උපාංග', p: 'ලබාගැනීමට සූදානම් බව දැනුම් දීමෙන් දින 60කට පසුවත් උපාංග නොගන්නේ නම්, දෙපාර්ශවයක් සම්බන්ධ කිරීමෙන් පසු ඒවා විකිණීමට සිදු විය හැක.' },
        { h: 'ඔබේ උපාංගයේ දත්ත', p: 'භාරදීමට පෙර වැදගත් දේ උපස්ථ කරගන්න. අප සැලකිලිමත් වුවත් දත්ත ගොඩනැගීම සහතික නොකෙරේ.' },
        { h: 'වෙළඳසැල් ඇණවුම්', p: 'වෙළඳසැලේ මිල ගණන් සජීවී වන අතර වෙනස් විය හැක. WhatsApp පිළිතුරක් ලැබුණු විට පමණක් ඇණවුම තහවුරු වේ.' },
      ]

  const sections = lang === 'si' ? si : en

  return (
    <div className="page-enter">
      <div className="relative overflow-hidden border-b border-line bg-white">
        <div className="pointer-events-none absolute inset-0 circuit circuit-fade opacity-60" aria-hidden="true" />
        <div className="wrap relative pb-8 pt-8 sm:pb-10 sm:pt-12">
          <button type="button" onClick={() => navigate('/')} className="inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink">
            <ArrowLeft size={13} />
            {t('legal.backHome')}
          </button>
          <h1 className="mt-3 text-[28px] sm:text-[36px]">{isPrivacy ? t('legal.privacyTitle') : t('legal.termsTitle')}</h1>
          <p className="mt-2 text-[12px] text-muted">{site.brand} · {lang === 'si' ? site.addressSi : site.addressEn}</p>
        </div>
      </div>
      <div className="wrap py-8 sm:py-12">
        <div className="mx-auto max-w-[720px] space-y-5">
          {sections.map((section) => (
            <section key={section.h} className="rounded-[18px] border border-line bg-white p-5">
              <h2 className="text-[15px]">{section.h}</h2>
              <p className="mt-1.5 text-[13px] leading-[1.75] text-slate-body">{section.p}</p>
            </section>
          ))}
          <p className="pt-2 text-[11.5px] text-muted">
            {site.email} · {site.phoneDisplay}
          </p>
        </div>
      </div>
    </div>
  )
}

export default LegalPage
