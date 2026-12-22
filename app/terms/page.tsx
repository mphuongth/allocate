import { legalMetadata, LegalPage } from '../LegalPage'

export const generateMetadata = () => legalMetadata('terms')

export default function TermsPage() {
  return LegalPage({ page: 'terms' })
}
