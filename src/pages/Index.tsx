import { lazy, Suspense } from "react";
import { motion } from "framer-motion";
import { SEOHead } from "@/components/SEOHead";
import { useTranslation } from "react-i18next";
import { MessageCircle, BookOpen, Calendar, Heart, Users, Star, GraduationCap, Church, CheckCircle2, Brain, X as XIcon, Check, HelpCircle, HandHeart, Copy, Compass, Send, Building2, Shield, EyeOff, Code2, Server, Globe, Headphones, ClipboardList, BookHeart, Bot, Mail, HeartHandshake, User, MapPin } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { ChurchBanner } from "@/components/ChurchBanner";
import { ReferralSection } from "@/components/ReferralSection";
import { EntryTiles } from "@/components/EntryTiles";
import { ChatHero } from "@/components/ChatHero";
import { LifeWheelProvider } from "@/components/LifeWheel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AppLogo } from "@/components/AppLogo";
import { ToolCard, useToolDefs } from "@/components/ToolCards";
import { useFavoriteTools } from "@/hooks/use-favorite-tools";
import { useAuth } from "@/hooks/use-auth";
import { AddToChatGPTButton } from "@/components/AddToChatGPTButton";

// BibleBotChat overlay removed - chat is now inline in ChatHero
const DailyImpulse = lazy(() => import("@/components/DailyImpulse"));
const DailySubscribe = lazy(() => import("@/components/DailySubscribe"));
const CrossMarquee = lazy(() =>
  import("@/components/kreuzwege/CrossMarquee").then((m) => ({ default: m.CrossMarquee })),
);
import { Separator } from "@/components/ui/separator";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Link } from "@/lib/router-compat";

const TELEGRAM_LINK = "https://t.me/meinbibelbot";

const BIBLE_EDITIONS_DATA = [
  { name: "Lutherbibel", year: "1912", traditionKey: "evangelical" },
  { name: "Schlachter Bibel", year: "2000", traditionKey: "freeChurch" },
  { name: "Elberfelder Bibel", year: "2006", traditionKey: "literal" },
];

const ToolsSection = () => {
  const { t } = useTranslation();
  const tools = useToolDefs();
  const { user } = useAuth();
  const { toggleFavorite, isFavorite } = useFavoriteTools();

  return (
    <section className="py-16 px-4">
      <div className="container mx-auto max-w-4xl">
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 text-sm font-medium text-primary bg-primary/10 px-4 py-1.5 rounded-full mb-4">
            <Compass className="h-4 w-4" />
            {t("tools.badge")}
          </div>
          <h2 className="text-3xl md:text-4xl font-bold text-foreground mb-3">
            {t("tools.title")}
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
            {t("tools.subtitle")}
          </p>
          {user && (
            <p className="text-xs text-muted-foreground mt-2">
              <Star className="inline h-3 w-3 text-primary mr-1" />
              {t("tools.favoriteTip")}
            </p>
          )}
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {tools.map((tool) => (
            <ToolCard
              key={tool.id}
              tool={tool}
              isFavorite={isFavorite(tool.id)}
              isLoggedIn={!!user}
              onToggleFavorite={() => toggleFavorite(tool.id)}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

// Ruhige Entdecken-Sektion: alle Nebenwege als schlichte Kacheln statt langer Marketing-Blöcke
const DiscoverGrid = () => {
  const { t } = useTranslation();

  const tiles = [
    { icon: HandHeart, to: "/gebetswand", label: t("nav.prayerWall") },
    { icon: GraduationCap, to: "/bibelquiz", label: t("nav.bibleQuiz") },
    { icon: MapPin, to: "/kreuzwege", label: t("nav.crossways", "Kreuzwege") },
    { icon: BookOpen, to: "/bible-search", label: t("nav.bibleSearch", "Bibelsuche") },
    { icon: Calendar, to: "/dashboard", label: t("nav.planner", "Messeplaner") },
    { icon: Building2, to: "/for-churches", label: t("institutions.badge") },
    { icon: HeartHandshake, to: "/fuer-seelsorger", label: t("nav.forCelebrants") },
    { icon: User, to: "/mein-bereich", label: t("meinBereichNav") },
    { icon: Bot, to: "/connect", label: t("nav.connectChatGPT", "In ChatGPT verbinden") },
    { icon: Users, to: "/ueber-uns", label: t("nav.about", "Über uns") },
    { icon: Heart, to: "/spenden", label: t("nav.donate", "Spenden") },
    { icon: Mail, to: "/kontakt", label: t("nav.contact", "Kontakt") },
  ];

  return (
    <section className="py-16 px-4">
      <div className="container mx-auto max-w-3xl">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 text-sm font-medium text-primary bg-primary/10 px-4 py-1.5 rounded-full mb-3">
            <Compass className="h-4 w-4" />
            {t("nav.explore", "Entdecken")}
          </div>
          <h2 className="text-3xl font-bold text-foreground mb-3">{t("discover.title")}</h2>
          <p className="text-muted-foreground max-w-xl mx-auto">{t("discover.subtitle")}</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {tiles.map((tile) => (
            <Link
              key={tile.to}
              to={tile.to}
              className="group flex items-center gap-2.5 rounded-xl border border-border bg-card/70 px-3.5 py-3 text-sm text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors"
            >
              <tile.icon className="h-4 w-4 text-primary shrink-0" />
              <span className="truncate">{tile.label}</span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
};

const Index = () => {
  const { t } = useTranslation();
  const trust = [
    { icon: EyeOff, label: t("sanctuary.trustAnon") },
    { icon: Heart, label: t("sanctuary.trustFree") },
    { icon: CheckCircle2, label: t("sanctuary.trustVerified") },
    { icon: Shield, label: t("sanctuary.trustEmergency") },
  ];

  return (
    <LifeWheelProvider>
    <div className="min-h-screen" style={{ background: "var(--gradient-hero)" }}>
      <SEOHead titleKey="meta.homeTitle" descKey="meta.homeDesc" path="/" />
      <ChurchBanner />
      <SiteHeader />

      <main>
        {/* Einziges sichtbares H1 steht im Chat-Hero; dieser Titel dient Screenreadern & SEO */}
        <p className="sr-only">BibleBot.Life · Dein Bibel-Begleiter</p>
        <ChatHero />

        <section className="px-4 py-12 sm:py-16">
          <div className="container mx-auto max-w-2xl">
            <Suspense fallback={<div className="h-20" />}>
              <DailyImpulse />
            </Suspense>
          </div>
        </section>

        <section className="px-4 pb-16" aria-label={t("sanctuary.trustAnon")}>
          <ul className="container mx-auto max-w-2xl grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
            {trust.map(({ icon: Icon, label }) => (
              <li key={label} className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
                <Icon className="h-5 w-5 text-primary" />
                {label}
              </li>
            ))}
          </ul>
        </section>

        {/* Entdecken – alle Nebenwege als ruhige Kacheln */}
        <DiscoverGrid />
      </main>

      {/* Footer */}
      <footer className="bg-foreground text-background py-12 px-4">
        <div className="container mx-auto max-w-4xl">
          <div className="flex items-center justify-center space-x-2 mb-6">
            <AppLogo className="h-10 w-10" invertTheme />
            <span className="text-2xl font-bold">BibleBot<span className="text-muted">.Life</span></span>
          </div>
          <p className="mb-4 text-center text-background/70">{t("footer.tagline")}</p>
          <p className="text-background/80 text-xs mb-6 max-w-2xl mx-auto text-center">{t("footer.disclaimer")}</p>
          
          <div className="border-t border-background/20 pt-6 mt-6">
            <div className="grid sm:grid-cols-2 gap-6 text-sm text-background/80 mb-8">
              <div>
                <p className="font-semibold text-background/70 mb-2">{t("footer.impressum")}</p>
                <p>Verein Tech4Good</p>
                <p>Industriestrasse 19</p>
                <p>5200 Brugg, Schweiz</p>
                <p className="mt-1">kontakt@biblebot.life</p>
                <p><a href="https://www.tech-4-good.ch" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">www.tech-4-good.ch</a></p>
              </div>
              <div>
                <p className="font-semibold text-background/70 mb-2">{t("footer.notes")}</p>
                <p>{t("footer.private")}</p>
                <p>{t("footer.noChat")}</p>
                <p>{t("footer.noTax")}</p>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm text-background/80 mb-4">
              <Link to="/impressum" className="hover:text-background/80 underline underline-offset-2">{t("footer.impressum")}</Link>
              <Link to="/datenschutz" className="hover:text-background/80 underline underline-offset-2">{t("footer.datenschutz")}</Link>
              <Link to="/for-churches" className="hover:text-background/80 underline underline-offset-2">{t("footer.forChurches")}</Link>
              <Link to="/fuer-seelsorger" className="hover:text-background/80 underline underline-offset-2">{t("footer.forCelebrants")}</Link>
              <Link to="/churches" className="hover:text-background/80 underline underline-offset-2">{t("church.directoryBadge")}</Link>
              <Link to="/spenden" className="hover:text-background/80 underline underline-offset-2">{t("nav.donate", "Spenden")}</Link>
              <Link to="/fuer-lehrkraefte" className="hover:text-background/80 underline underline-offset-2">{t("nav.forTeachers", "Für Lehrpersonen")}</Link>
              <Link to="/for-institutions" className="hover:text-background/80 underline underline-offset-2">{t("nav.forInstitutions", "Für Institutionen")}</Link>
              <Link to="/widget" className="hover:text-background/80 underline underline-offset-2">Widget</Link>
              <Link to="/dashboard" className="hover:text-background/80 underline underline-offset-2">{t("nav.dashboard", "Messeplaner")}</Link>
              <Link to="/kontakt" className="hover:text-background/80 underline underline-offset-2">{t("nav.contact", "Kontakt")}</Link>
              <Link to="/ueber-uns" className="hover:text-background/80 underline underline-offset-2">{t("nav.about", "Über uns")}</Link>
            </div>

            <p className="text-background/70 text-xs text-center mb-1">© 2026 BibleBot.Life</p>
            <p className="text-background/80 text-sm text-center">{t("footer.love")}</p>
          </div>
        </div>
      </footer>

      {/* BibleBotChat overlay removed - chat is inline in hero */}
    </div>
    </LifeWheelProvider>
  );
};

export default Index;
