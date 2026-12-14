import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { prepareChemicalInputs } from '@/lib/chemical-inputs'
import type { ConvertResult } from '@/lib/chemistry-service'
import QuantityReadings from '@/components/QuantityReadings'

it('shows how the quantity was interpreted without inventing a scalar', () => {
  const quantity = '1.240 – 1.245 grams'
  const steps = [{stepNumber: 1, description: 'Weigh salt.', conditions: {temperature:null, duration:null, atmosphere:null}, chemicals: [{name:'salt', quantity, role:'reagent', quantityKg:null, quantityMl:null}]}]
  const quantity_context = {kind:'range', raw:quantity, min_value:1.24, max_value:1.245, unit:'g'}
  const result = prepareChemicalInputs(steps, {results:[{chemical_name:'salt', input_quantity:quantity, quantity_context, reference_status:'available', data_source:'cache'} as ConvertResult]})
  expect(result.enrichedChemicals[0].quantity_context).toEqual(quantity_context)
  expect(result.scoreChemicals[0].quantity_g).toBeNull()
  const html = renderToStaticMarkup(createElement(QuantityReadings, { materials:result.enrichedChemicals }))
  expect(html).toContain(quantity)
  expect(html).toContain('range')
})
