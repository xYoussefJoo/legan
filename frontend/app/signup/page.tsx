import type { Metadata } from "next";
import SignupScreen from "@/components/signup/SignupScreen";

export const metadata: Metadata = {
  title: "إنشاء حساب العميد | شؤون الامتحانات",
  description:
    "أنشئ أول حساب إدارة لنظام شؤون الامتحانات: التوزيع، الجدول، والمراقبات في مكان واحد.",
};

export default function SignupPage() {
  return <SignupScreen />;
}
