import { createContext, useContext } from 'react'

// Everything a widget needs: loaded data, the period split, scope, navigation, targets.
export const DashContext = createContext(null)
export const useDash = () => useContext(DashContext)

// The layout item a widget is rendering for (its own title, etc.)
export const ItemContext = createContext(null)
export const useItem = () => useContext(ItemContext)
