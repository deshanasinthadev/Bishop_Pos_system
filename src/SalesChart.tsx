import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { money } from './ui-helpers'

export default function SalesChart({ data }: { data: { day: string; revenue: number; expenses: number | null }[] }) {
  const tick = (day: string) => new Intl.DateTimeFormat('en-LK', { day: 'numeric', month: 'short', timeZone: 'Asia/Colombo' }).format(new Date(day))
  return <div className="chart-wrap" role="img" aria-label="Daily recognized revenue and operating expenses">
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 12, right: 15, bottom: 4, left: 2 }}>
        <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4" />
        <XAxis dataKey="day" tickFormatter={tick} tickLine={false} axisLine={false} tick={{ fill: '#64748b', fontSize: 11 }} />
        <YAxis tickFormatter={value => new Intl.NumberFormat('en-LK', { notation: 'compact' }).format(value)} tickLine={false} axisLine={false} tick={{ fill: '#64748b', fontSize: 11 }} width={45} />
        <Tooltip formatter={(value: number) => money(value)} labelFormatter={tick} />
        <Area name="Revenue" dataKey="revenue" type="monotone" stroke="#2563eb" strokeWidth={2.5} fill="#dbeafe" fillOpacity={.65} isAnimationActive={false} />
        {data.some(day => day.expenses !== null) && <Area name="Expenses" dataKey="expenses" type="monotone" stroke="#d97706" strokeWidth={2} fill="#fef3c7" fillOpacity={.35} isAnimationActive={false} />}
      </AreaChart>
    </ResponsiveContainer>
  </div>
}
