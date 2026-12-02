import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'

// Con la suite completa en paralelo la PC se carga y un render puede tardar más de 1 s: findBy/waitFor esperan hasta 5 s.
configure({ asyncUtilTimeout: 5000 })

// La persona elegida se guarda en localStorage: cada prueba arranca sin elección previa.
beforeEach(() => { localStorage.clear() })
