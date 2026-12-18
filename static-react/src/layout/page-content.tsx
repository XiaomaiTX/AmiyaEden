import { PageContainer } from '@/components/ui/page-layout'
import { Outlet } from 'react-router-dom'

export function PageContent() {
  return (
    <main className="min-h-0 min-w-0 flex-1 overflow-auto p-3 sm:p-4 lg:p-6">
      <PageContainer>
        <Outlet />
      </PageContainer>
    </main>
  )
}
