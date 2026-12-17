import type { Metadata } from 'next';
import { ContactSection, LegalPage, LegalSection } from '@/components/site/LegalPage';

export const metadata: Metadata = { title: 'Privacy | SoroCart', description: 'What SoroCart stores, who receives it and how to delete it.' };

// Keep this in step with src/lib/account/ (what deletion and export do) and src/lib/auth/session.ts (cookies).
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy" updated="17 December 2026">
      <p>SoroCart lets people build online stores and take orders paid on the Stellar Testnet. This page says what we store, why, and how to remove it. We do not sell your data or show ads.</p>

      <LegalSection title="What we store">
        <ul>
          <li><strong>Store owners:</strong> your email address, Google account ID and Stellar wallet address, whichever you sign in with; your stores, products and settings; and your plan and payments.</li>
          <li><strong>Shoppers:</strong> your email address and, if you use Google, your name and Google account ID. Each store has its own separate shopper account.</li>
          <li><strong>Orders:</strong> the name, email, phone number and address given at checkout, a map location if you add one, what was bought, the payment, and messages about a problem with the order.</li>
          <li><strong>Contact forms and newsletters:</strong> what you send to a store through them.</li>
          <li><strong>Network address:</strong> a scrambled form of it is kept for about ten minutes when you sign in, check out or send a form, to stop abuse.</li>
        </ul>
        <p>Order details, contact messages and newsletter sign-ups go to the owner of that store, who is responsible for how they use them.</p>
      </LegalSection>

      <LegalSection title="Signing in with Google">
        <p>Signing in with Google is optional. If you choose it, Google sends us your basic profile. We ask for nothing else, such as your contacts, files or Gmail messages.</p>
        <ul>
          <li><strong>What we keep:</strong> your email address and Google account ID and, for shoppers, your name. We do not keep your profile picture or any key that would let us open your Google account later.</li>
          <li><strong>What we use it for:</strong> creating your account, recognising you when you sign in again, and filling in your details at checkout. We do not use it for advertising or to train AI models.</li>
          <li><strong>Who receives it:</strong> the hosting and database providers that run SoroCart. A store owner receives the name and email on an order you place. We do not sell it or pass it to anyone else.</li>
          <li><strong>How long we keep it:</strong> until you delete your account, as described below. You can also remove SoroCart&apos;s access in your Google account settings.</li>
        </ul>
        <p>SoroCart&apos;s use of information received from Google APIs follows the <a className="font-medium text-blue-700 underline underline-offset-2 dark:text-blue-300" href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including its Limited Use requirements.</p>
      </LegalSection>

      <LegalSection title="Cookies and browser storage">
        <p>We use cookies only to keep you signed in, to complete a sign-in and to remember your cart. Your browser also keeps builder preferences, such as auto-save, on your device. There are no advertising or tracking cookies.</p>
      </LegalSection>

      <LegalSection title="Who else receives data">
        <ul>
          <li><strong>Hosting and database providers</strong> run the app and store its data.</li>
          <li><strong>Cloudflare</strong> stores the pictures owners upload. Anyone with a picture&apos;s address can see it.</li>
          <li><strong>Google</strong>, if you choose to sign in with it.</li>
          <li><strong>Resend</strong> delivers sign-in codes to your email address.</li>
          <li><strong>The Stellar network</strong> receives payments. Wallet addresses, amounts and payment references on it are public and permanent. Nobody, including us, can delete them.</li>
          <li><strong>Trustless Work</strong> runs the contracts that hold a payment until delivery. It receives the wallet addresses, the amount and our reference for the order, and no names or contact details.</li>
          <li><strong>Fystack</strong>, if you ask us to create a wallet. It keeps the wallet&apos;s key and receives our reference for your account, and the amount and address of each withdrawal.</li>
          <li><strong>Gaian</strong>, if you cash out to a bank. It receives the text of the bank QR code, the amount and your wallet address, with a made-up identity instead of yours. We keep the bank&apos;s name and the last 4 digits of the account, not the code.</li>
          <li><strong>OpenStreetMap</strong> supplies the map at checkout and receives your IP address when the map loads.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Download your data">
        <p>Store owners can download their account, stores, products, orders and invoices as one file from Account settings. Shoppers can see their orders under My orders in each store.</p>
      </LegalSection>

      <LegalSection title="Delete a store owner account">
        <p>Choose Delete account in Account settings. It takes effect at once and cannot be undone. You first need to finish pending orders, refunds you still owe and open order problems.</p>
        <ul>
          <li><strong>Deleted:</strong> your sign-in details, your stores&apos; pages, products, uploaded pictures, addresses and settings, and your shoppers&apos; accounts, contact messages and newsletter sign-ups.</li>
          <li><strong>Kept:</strong> past orders, refunds, plan payments and commission statements, with the store&apos;s name and the Stellar transaction details. Names, emails, phone numbers, addresses and messages are removed from them.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Delete a shopper account">
        <p>Choose Delete account under My orders in the store. You can do this once the store has completed or cancelled your open orders.</p>
        <ul>
          <li><strong>Deleted:</strong> your sign-in details and cart.</li>
          <li><strong>Kept:</strong> the store&apos;s record of your finished orders, without your name, email, phone number, address or messages.</li>
          <li><strong>Not included:</strong> contact messages and newsletter sign-ups you sent to the store, and accounts you have in other stores.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Records and backups">
        <p>We keep a log of actions taken by platform admins, which can name the account concerned. Deleted data can remain in database backups until those backups are replaced.</p>
      </LegalSection>
      <ContactSection />
    </LegalPage>
  );
}
