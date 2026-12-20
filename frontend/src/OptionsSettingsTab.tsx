// Settings > Options: the risk-free rate /options prices IV and Greeks with (app/routers/options.py), and the
// option datasets the backtester reads - the built-in ones and custom sources added by link (OptionsDatasets).
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Input, toast } from '@/design-system'
import { getOptionsSettings, setOptionsSettings } from '@/services/api'
import OptionsDatasets from './OptionsDatasets'

export default function OptionsSettingsTab() {
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: ['optionsSettings'],
    queryFn: getOptionsSettings,
  })
  const [rate, setRate] = useState<string | null>(null)
  const value = rate ?? (data ? String(data.risk_free_rate) : '')
  const n = Number(value)
  const valid = value.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 20
  const save = useMutation({
    mutationFn: () => setOptionsSettings(n),
    onSuccess: (next) => {
      queryClient.setQueryData(['optionsSettings'], next)
      queryClient.invalidateQueries({ queryKey: ['options'] }) // chains re-priced at the new rate
      setRate(null)
      toast.success('Options rate saved')
    },
    onError: (e) => toast.error(e.message),
  })
  return (
    <div className="space-y-6">
      <div className="max-w-md space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-medium">Risk-free rate (% a year)</p>
          <Input
            inputMode="decimal"
            value={value}
            onChange={(e) => setRate(e.target.value)}
            placeholder="e.g. 5.5"
          />
          <p className="text-xs text-muted-foreground">
            Used for implied volatility and Greeks on the Options page. Use the latest 91-day Treasury bill
            cut-off yield (published after each weekly RBI auction). Default {data?.default ?? 5.5}%. A point
            either way moves IV only slightly, mostly on longer expiries.
          </p>
          {!valid && value !== '' && <p className="text-xs text-down">Enter a number between 0 and 20.</p>}
        </div>
        <Button
          size="sm"
          disabled={!valid || save.isPending || rate === null || n === data?.risk_free_rate}
          onClick={() => save.mutate()}
        >
          Save
        </Button>
      </div>
      <div>
        <p className="text-sm font-medium">Datasets</p>
        <p className="text-xs text-muted-foreground">
          Option history for the backtester on the Options page: the built-in sets below, plus any dataset you
          add by link.
        </p>
        <OptionsDatasets />
      </div>
    </div>
  )
}
