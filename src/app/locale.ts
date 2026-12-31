import type { AppLanguage } from "./preferences";

const strings = {
  en: {
    home: "Home", explore: "Explore", search: "Search", favorites: "Favorites", history: "History", profile: "Profile",
    all: "All", videos: "Videos", photos: "Photos", audio: "Audio", searchPlaceholder: "Search your library",
    refresh: "Refresh library", displayName: "Telegram profile", language: "Language", appearance: "Light appearance",
    autoNext: "Automatically play the next available item", savePreferences: "Preferences save on this device.",
    emptyTitle: "Your next favorite starts here", emptyDescription: "Approved media from connected communities will appear here.",
    noMatches: "No matches found", retry: "Retry", endSession: "End library session", closePlayer: "Close media details",
    recent: "Recently added", heroCaption: "A private home for media your communities choose to share.",
    heroFirst: "Stories worth", heroSecond: "coming back to.",
  },
  bn: {
    home: "হোম", explore: "অন্বেষণ", search: "খুঁজুন", favorites: "পছন্দের", history: "ইতিহাস", profile: "প্রোফাইল",
    all: "সব", videos: "ভিডিও", photos: "ছবি", audio: "অডিও", searchPlaceholder: "লাইব্রেরিতে খুঁজুন",
    refresh: "লাইব্রেরি রিফ্রেশ", displayName: "টেলিগ্রাম প্রোফাইল", language: "ভাষা", appearance: "হালকা থিম",
    autoNext: "পরবর্তী উপলভ্য মিডিয়া স্বয়ংক্রিয়ভাবে চালান", savePreferences: "পছন্দসমূহ এই ডিভাইসে সংরক্ষিত হয়।",
    emptyTitle: "আপনার পরের প্রিয় মিডিয়া এখানে", emptyDescription: "অনুমোদিত কমিউনিটি মিডিয়া এখানে দেখানো হবে।",
    noMatches: "কোনো ফলাফল নেই", retry: "আবার চেষ্টা", endSession: "লাইব্রেরি সেশন শেষ", closePlayer: "মিডিয়া বন্ধ করুন",
    recent: "সাম্প্রতিক যোগ", heroCaption: "কমিউনিটির শেয়ার করা মিডিয়ার ব্যক্তিগত ঠিকানা।",
    heroFirst: "ফিরে আসার মতো", heroSecond: "গল্পের ঠিকানা।",
  },
  ar: {
    home: "الرئيسية", explore: "استكشاف", search: "بحث", favorites: "المفضلة", history: "السجل", profile: "الملف الشخصي",
    all: "الكل", videos: "فيديو", photos: "صور", audio: "صوت", searchPlaceholder: "ابحث في مكتبتك",
    refresh: "تحديث المكتبة", displayName: "ملف تيليجرام", language: "اللغة", appearance: "المظهر الفاتح",
    autoNext: "تشغيل العنصر التالي المتاح تلقائياً", savePreferences: "تُحفظ التفضيلات على هذا الجهاز.",
    emptyTitle: "محتواك المفضل التالي يبدأ هنا", emptyDescription: "ستظهر هنا الوسائط المعتمدة من المجتمعات المتصلة.",
    noMatches: "لم يتم العثور على نتائج", retry: "إعادة المحاولة", endSession: "إنهاء جلسة المكتبة", closePlayer: "إغلاق تفاصيل الوسائط",
    recent: "أُضيف مؤخراً", heroCaption: "مساحة خاصة للوسائط التي تختار مجتمعاتك مشاركتها.",
    heroFirst: "حكايات تستحق", heroSecond: "العودة إليها.",
  },
  hi: {
    home: "होम", explore: "खोजें", search: "खोज", favorites: "पसंदीदा", history: "इतिहास", profile: "प्रोफ़ाइल",
    all: "सभी", videos: "वीडियो", photos: "फ़ोटो", audio: "ऑडियो", searchPlaceholder: "लाइब्रेरी में खोजें",
    refresh: "लाइब्रेरी रीफ़्रेश करें", displayName: "टेलीग्राम प्रोफ़ाइल", language: "भाषा", appearance: "हल्का रूप",
    autoNext: "अगला उपलब्ध मीडिया अपने आप चलाएँ", savePreferences: "पसंद इस डिवाइस पर सेव होती हैं।",
    emptyTitle: "आपका अगला पसंदीदा यहाँ मिलेगा", emptyDescription: "स्वीकृत कम्युनिटी मीडिया यहाँ दिखाई देगा।",
    noMatches: "कोई परिणाम नहीं मिला", retry: "फिर प्रयास करें", endSession: "लाइब्रेरी सत्र समाप्त करें", closePlayer: "मीडिया विवरण बंद करें",
    recent: "हाल ही में जोड़ा गया", heroCaption: "आपके समुदायों द्वारा साझा मीडिया का निजी स्थान।",
    heroFirst: "ऐसी कहानियाँ", heroSecond: "जहाँ लौटें।",
  },
  ur: {
    home: "صفحہ اول", explore: "دریافت", search: "تلاش", favorites: "پسندیدہ", history: "سرگزشت", profile: "پروفائل",
    all: "سب", videos: "ویڈیوز", photos: "تصاویر", audio: "آڈیو", searchPlaceholder: "لائبریری میں تلاش کریں",
    refresh: "لائبریری تازہ کریں", displayName: "ٹیلیگرام پروفائل", language: "زبان", appearance: "روشن انداز",
    autoNext: "اگلا دستیاب میڈیا خودکار چلائیں", savePreferences: "ترجیحات اس آلے پر محفوظ ہیں۔",
    emptyTitle: "آپ کا اگلا پسندیدہ یہاں ہے", emptyDescription: "منظور شدہ کمیونٹی میڈیا یہاں دکھایا جائے گا۔",
    noMatches: "کوئی نتیجہ نہیں ملا", retry: "دوبارہ کوشش", endSession: "لائبریری سیشن ختم کریں", closePlayer: "میڈیا کی تفصیل بند کریں",
    recent: "حال ہی میں شامل", heroCaption: "آپ کی کمیونٹیز کے منتخب کردہ میڈیا کی نجی جگہ۔",
    heroFirst: "کہانیاں جن کی طرف", heroSecond: "واپس لوٹیں۔",
  },
} satisfies Record<AppLanguage, Record<string, string>>;

export type LocaleKey = keyof typeof strings.en;

export function text(language: AppLanguage, key: LocaleKey): string {
  return strings[language][key];
}
