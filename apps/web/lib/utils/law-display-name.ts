const LAW_DISPLAY_NAMES: Record<string, string> = {
  "labour_law|14|2025": "قانون العمل",
  "financial_law|6|2022": "قانون المالية العامة الموحد",
  "personal_affairs|1|2000": "قانون المرافعات في مسائل الأحوال الشخصية",
  "personal_affairs|25|1920": "قانون الأحوال الشخصية",
  "personal_affairs|25|1929": "قانون الأحوال الشخصية",
  "personal_affairs|1086|2000": "قرار وزاري",
  "personal_affairs|1087|2000": "قرار وزاري",
  "personal_affairs|1088|2000": "قرار وزاري",
  "personal_affairs|1089|2000": "قرار وزاري",
  "personal_affairs|1090|2000": "قرار وزاري",
  "personal_affairs|3269|1985": "قرار وزاري",
  "inheritance|77|1943": "قانون المواريث",
  "inheritance|35|1944": "قانون العمل بأحكام الميراث والوصية",
  "wills|71|1946": "قانون الوصية",
  "guardianship|118|1952": "قانون الولاية على النفس",
  "guardianship|119|1952": "قانون الولاية على المال",
};

export function lawDisplayName(input: {
  lawName: string;
  lawNumber: string | null;
  year: string | null;
}): string {
  const key = `${input.lawName}|${input.lawNumber ?? ""}|${input.year ?? ""}`;
  return LAW_DISPLAY_NAMES[key] ?? input.lawName;
}
