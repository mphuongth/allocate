import { legalMetadata, LegalPage } from '../LegalPage'

export const generateMetadata = () => legalMetadata('privacy')

export default function PrivacyPage() {
  return LegalPage({ page: 'privacy' })
}
